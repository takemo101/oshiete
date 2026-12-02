import { describe, expect, it } from 'vitest';
import type { SurveyId } from '../../src/shared';
import { createBrowserProgressStore } from '../../src/web/persistence/progress-store';
import { createBrowserPreferenceStore } from '../../src/web/persistence/ui-preferences';

const sid = 'demo' as SurveyId;
const sheet = {
  answers: { q1: { value: 'a', comment: '補足' } },
  respondent: '田中',
  startedAt: '2026-01-01T00:00:00Z',
  updatedAt: null,
  finished: false,
};

class FakeStorage implements Storage {
  data = new Map<string, string>();
  failWrites = false;
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
}

describe('途中保存（localStorage）', () => {
  it('キー oshiete:v1:<id> に、{hash, state, last, started, fromReview} で書き、そのまま読み戻せる', () => {
    const storage = new FakeStorage();
    const store = createBrowserProgressStore(storage);
    expect(store.save(sid, { hash: 'h1', sheet, last: 'q1', started: true, fromReview: false })).toBe(true);
    expect(Object.keys(JSON.parse(storage.getItem('oshiete:v1:demo') ?? '{}')).sort()).toEqual([
      'fromReview',
      'hash',
      'last',
      'started',
      'state',
    ]);
    expect(store.load(sid)).toEqual({ hash: 'h1', sheet, last: 'q1', started: true });
  });

  it('AI モード：最後に送った回答（sent）も、覚えて、読み戻す。なければ undefined', () => {
    const storage = new FakeStorage();
    const store = createBrowserProgressStore(storage);
    const sent = { q1: { value: 'a' } };
    store.save(sid, { hash: 'h1', sheet, last: null, started: true, fromReview: false, sent });
    expect(store.load(sid)?.sent).toEqual(sent);
    store.save(sid, { hash: 'h1', sheet, last: null, started: true, fromReview: false });
    expect(store.load(sid)?.sent).toBeUndefined();
  });

  it('壊れた記録は、使わない（空として始める）', () => {
    const storage = new FakeStorage();
    storage.setItem('oshiete:v1:demo', '{broken');
    expect(createBrowserProgressStore(storage).load(sid)).toBeNull();
    storage.setItem('oshiete:v1:demo', JSON.stringify({ hash: 'h', state: 'oops' }));
    expect(createBrowserProgressStore(storage).load(sid)).toBeNull();
  });

  it('読めない回答は、その 1 件だけを落とし、ほかは残す', () => {
    const storage = new FakeStorage();
    storage.setItem(
      'oshiete:v1:demo',
      JSON.stringify({
        hash: 'h',
        state: { answers: { ok: { value: 3 }, bad: { value: { nested: { deep: 1 } } }, worse: 'text' }, respondent: 5 },
      }),
    );
    const loaded = createBrowserProgressStore(storage).load(sid);
    expect(loaded?.sheet.answers).toEqual({ ok: { value: 3 } });
    expect(loaded?.sheet.respondent).toBe('');
    expect(loaded?.started).toBe(false);
  });

  it('古いピンの位置は、0〜100 に丸める。読めないピンは、落とす', () => {
    const storage = new FakeStorage();
    storage.setItem(
      'oshiete:v1:demo',
      JSON.stringify({
        state: {
          answers: {
            ui: {
              pins: [
                { opt: 'a', block: 0, x: 120.46, y: -3, text: 'ここ' },
                { opt: 'a', block: 'x', x: 1, y: 1, text: 'ダメ' },
              ],
            },
          },
        },
      }),
    );
    expect(createBrowserProgressStore(storage).load(sid)?.sheet.answers.ui?.pins).toEqual([
      { opt: 'a', block: 0, x: 100, y: 0, text: 'ここ' },
    ]);
  });

  it('書けなくなったら（Fault）、保存をやめ、メモリだけで動き続けられるよう false を返す', () => {
    const storage = new FakeStorage();
    const store = createBrowserProgressStore(storage);
    expect(store.writable).toBe(true);
    storage.failWrites = true;
    expect(store.save(sid, { hash: 'h', sheet, last: null, started: false, fromReview: false })).toBe(false);
    expect(store.writable).toBe(false);
    expect(store.save(sid, { hash: 'h', sheet, last: null, started: false, fromReview: false })).toBe(false);
  });

  it('使えない保存先（null・最初から書けない）は、使えないと知らせる', () => {
    expect(createBrowserProgressStore(null).writable).toBe(false);
    const storage = new FakeStorage();
    storage.failWrites = true;
    expect(createBrowserProgressStore(storage).writable).toBe(false);
  });
});

describe('画面の設定（oshiete:ui:v1）', () => {
  it('既定は、一覧を開く。覚えた値を、読み戻す', () => {
    const storage = new FakeStorage();
    const prefs = createBrowserPreferenceStore(storage);
    expect(prefs.load().outlineOpen).toBe(true);
    prefs.save({ outlineOpen: false, dismissedMessages: { demo: 'm2' } });
    expect(JSON.parse(storage.getItem('oshiete:ui:v1') ?? '{}')).toEqual({
      outlineOpen: false,
      dismissedMessages: { demo: 'm2' },
    });
    expect(prefs.load()).toEqual({ outlineOpen: false, dismissedMessages: { demo: 'm2' } });
  });

  it('壊れていても、書けなくても、既定で動く', () => {
    const storage = new FakeStorage();
    storage.setItem('oshiete:ui:v1', 'not json');
    storage.failWrites = true;
    const prefs = createBrowserPreferenceStore(storage);
    expect(prefs.load().outlineOpen).toBe(true);
    prefs.save({ outlineOpen: false, dismissedMessages: {} });
    expect(prefs.load().outlineOpen).toBe(true); // 書けなかったので、既定のまま
  });
});

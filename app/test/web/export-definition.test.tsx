// @vitest-environment jsdom
// メニューの「アンケートの定義（.json）を書き出す」：画面に出ている、お客様向けの定義を、受け取った JSON のまま書き出す。
import { act, screen } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, parseSurvey } from '../../src/shared';
import { parseDefinition } from '../../src/web/definition';
import { readEmbedded } from '../../src/web/embedded';
import type { ServerMeta } from '../../src/web/features/session/api';
import { createHarness, fakeSessionApi, installBrowserFakes, renderApp, SAMPLE } from './support';

interface Saved {
  readonly name: string;
  readonly text: Promise<string>;
}

/** ダウンロードを受け止める（`<a download>` のクリックと、その Blob） */
function captureDownloads(): Saved[] {
  const saved: Saved[] = [];
  const blobs: Blob[] = [];
  URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
    if (blob instanceof Blob) blobs.push(blob);
    return `blob:test-${blobs.length}`;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    const blob = blobs[blobs.length - 1];
    if (blob) saved.push({ name: this.download, text: blob.text() });
  });
  return saved;
}

const meta = (over: Partial<ServerMeta> = {}): ServerMeta => ({
  closed: false,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: null,
  ...over,
});

/** `parseSurvey` が、正規化で変えてしまう書き方（`version` が数・`description` なし・画像は埋め込み）を含む定義 */
const RAW = {
  format: 'oshiete.survey/1',
  id: 'cafe-menu',
  title: 'カフェのアンケート',
  version: 2,
  sections: [
    {
      title: '好み',
      questions: [
        {
          id: 'drink',
          type: 'single',
          title: '好きな飲み物は？',
          description: '![店](data:image/png;base64,iVBORw0KGgo=)',
          options: [
            { id: 'a', label: 'コーヒー' },
            { id: 'b', label: '紅茶' },
          ],
        },
      ],
    },
  ],
};

function embeddedDoc(raw: unknown): Document {
  const doc = document.implementation.createHTMLDocument('t');
  const script = doc.createElement('script');
  script.type = 'application/json';
  script.id = 'oshiete-survey';
  script.textContent = JSON.stringify(raw);
  doc.body.append(script);
  return doc;
}

const openMenu = async (user: UserEvent) => user.click(screen.getByRole('button', { name: 'メニュー' }));
const EXPORT = 'アンケートの定義（.json）を書き出す';

beforeEach(() => installBrowserFakes());
afterEach(() => vi.restoreAllMocks());

describe('定義の書き出し（メニュー）', () => {
  it('オフライン：<id>.survey.json に、埋め込まれた JSON を、2 スペースで整えて書き出す（正規化した値ではない）', async () => {
    const saved = captureDownloads();
    const read = readEmbedded(embeddedDoc(RAW));
    if (!read.ok) throw new Error('埋め込みを読めません');
    const { store } = createHarness(read.value.survey);
    renderApp(store);
    const user = userEvent.setup();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: EXPORT }));

    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe('cafe-menu.survey.json');
    const text = (await saved[0]?.text) ?? '';
    expect(text).toBe(`${JSON.stringify(RAW, null, 2)}\n`);
    expect(JSON.parse(text)).toEqual(RAW); // `version` は数のまま・`description` は足さない
    expect(parseSurvey(JSON.parse(text)).ok).toBe(true); // そのまま、`check`・`build` に渡せる
  });

  it('AI モード：AI が足した節（round）を含む、いまの定義を書き出す', async () => {
    const saved = captureDownloads();
    const first = parseDefinition(RAW);
    if (!first.ok) throw new Error('定義の誤り');
    const { store } = createHarness(first.value.survey, { api: fakeSessionApi() });
    renderApp(store);
    const grown = {
      ...RAW,
      sections: [
        ...RAW.sections,
        { title: '深掘り', round: 2, questions: [{ id: 'deep', type: 'text', title: 'もう少し教えてください' }] },
      ],
    };
    const next = parseDefinition(grown);
    if (!next.ok) throw new Error('定義の誤り');
    act(() =>
      store.getState().receiveSurvey({ survey: next.value.survey, hash: asSurveyHash('h2'), meta: meta({ round: 2 }) }),
    );
    const user = userEvent.setup();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: EXPORT }));

    const written = JSON.parse((await saved[0]?.text) ?? '{}');
    expect(written).toEqual(grown);
    expect(written.sections[1]).toMatchObject({ round: 2, title: '深掘り' });
  });

  it('終了したあと（AI モードで終了・ホスト型で参照のみ）も、メニューにある', async () => {
    const saved = captureDownloads();
    const first = parseDefinition(RAW);
    if (!first.ok) throw new Error('定義の誤り');
    const { store } = createHarness(first.value.survey, {
      api: fakeSessionApi(),
      host: { deadline: null },
    });
    renderApp(store);
    act(() => store.getState().receiveClosed('ご協力ありがとうございました。'));
    expect(store.getState().link?.closed).toBe(true);
    const user = userEvent.setup();
    await openMenu(user);
    expect(screen.queryByRole('menuitem', { name: '最初からやり直す' })).toBeNull(); // 見るだけ
    await user.click(screen.getByRole('menuitem', { name: EXPORT }));

    expect(saved[0]?.name).toBe('cafe-menu.survey.json');
    expect(JSON.parse((await saved[0]?.text) ?? '{}')).toEqual(RAW);
  });

  it('SAMPLE：どの種類の質問があっても、そのまま書き出せる', async () => {
    const saved = captureDownloads();
    const parsed = parseDefinition(SAMPLE);
    if (!parsed.ok) throw new Error('定義の誤り');
    renderApp(createHarness(parsed.value.survey).store);
    const user = userEvent.setup();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: EXPORT }));
    expect(saved[0]?.name).toBe('web-test.survey.json');
    expect(JSON.parse((await saved[0]?.text) ?? '{}')).toEqual(SAMPLE);
  });
});

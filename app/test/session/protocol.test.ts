// 境界の入力（画面の本文・apply の標準入力）を、検査して型つきの値にする。
import { describe, expect, it } from 'vitest';
import { parseApplyInput, parseCloseBody, parseMoreBody, parseStateBody, Session, type Survey } from '../../src/shared';
import { compareSurvey, demoSurvey, stateBody } from '../support/demo-survey';

const NOW = '2025-02-03T04:05:06.000Z';
const surveyOf = (raw = demoSurvey()): Survey => {
  const s = Session.open({ raw, baseDir: null, now: NOW });
  if (!s.ok) throw new Error(JSON.stringify(s.errors));
  return s.value.survey;
};

describe('parseStateBody（PUT state・POST submit）', () => {
  it('知らない質問・知らないキーは捨て、更新時刻はサーバーが付ける', () => {
    const r = parseStateBody(
      surveyOf(),
      stateBody({
        tool: { value: 'excel' },
        ghost: { value: 1 },
        pain: { value: ['double'], junk: 1 },
        tip: 5,
        empty: {},
      }),
      NOW,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.value.answers).toEqual({ tool: { value: 'excel' }, pain: { value: ['double'] } });
    expect(r.value).toMatchObject({
      respondent: '田中',
      startedAt: '2025-01-01T00:00:00.000Z',
      updatedAt: NOW,
      finished: false,
    });
  });

  it('本文の形が違えば、日本語の問題を返す（オブジェクトでない・answers が配列・値の形が違う）', () => {
    const s = surveyOf();
    const root = parseStateBody(s, 'text', NOW);
    expect(root.ok === false && root.errors[0]?.message).toBe('本文が、JSON のオブジェクトではありません');
    const list = parseStateBody(s, { answers: [] }, NOW);
    expect(list.ok === false && list.errors[0]?.path).toBe('answers');
    const shape = parseStateBody(s, { answers: { tool: { value: { nested: { deeper: 1 } } } } }, NOW);
    expect(shape.ok === false && shape.errors[0]?.path.startsWith('answers.tool')).toBe(true);
    expect(parseStateBody(s, {}, NOW).ok).toBe(true);
  });

  it('長すぎる名前・開始時刻は切り詰める。finished は true のときだけ true', () => {
    const r = parseStateBody(
      surveyOf(),
      { respondent: 'あ'.repeat(300), startedAt: 'x'.repeat(100), finished: true },
      NOW,
    );
    if (!r.ok) throw new Error('失敗');
    expect(r.value.respondent.length).toBe(200);
    expect(r.value.startedAt?.length).toBe(40);
    expect(r.value.finished).toBe(true);
  });

  it('compare：案ごとの意見とピンは、定義にある案・画像だけ残し、ピンは 50 個まで。値が空でも残る', () => {
    const s = surveyOf(compareSurvey());
    const pins = Array.from({ length: 60 }, (_, i) => ({
      opt: 'a',
      block: 1,
      x: 10 + i / 100,
      y: 99.96,
      text: `p${i}`,
    }));
    const r = parseStateBody(
      s,
      {
        answers: {
          ui: {
            notes: { a: '明るい', b: '  ', zzz: '知らない案' },
            pins: [
              { opt: 'zzz', block: 0, x: 1, y: 1, text: '捨てる' },
              { opt: 'a', block: 9, x: 1, y: 1, text: '画像がない' },
              ...pins,
            ],
          },
        },
      },
      NOW,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const ui = r.value.answers.ui;
    expect(ui?.value).toBeUndefined();
    expect(ui?.notes).toEqual({ a: '明るい' });
    expect(ui?.pins?.length).toBe(50);
    expect(ui?.pins?.[0]).toEqual({ opt: 'a', block: 1, x: 10, y: 100, text: 'p0' });
  });

  it('compare 以外の質問には、notes・pins を載せない', () => {
    const r = parseStateBody(
      surveyOf(),
      {
        answers: {
          tool: { value: 'excel', notes: { excel: 'x' }, pins: [{ opt: 'excel', block: 0, x: 1, y: 1, text: 't' }] },
        },
      },
      NOW,
    );
    expect(r.ok && r.value.answers.tool).toEqual({ value: 'excel' });
  });
});

describe('parseMoreBody（POST more）', () => {
  const s = surveyOf(compareSurvey());
  it('数は 1〜3。state は省略できる（その場合は、サーバーの回答を使う）', () => {
    const r = parseMoreBody(
      s,
      { question: 'ui', count: 2, prompt: 'もっと', state: stateBody({ ui: { value: 'a' } }) },
      NOW,
    );
    if (!r.ok) throw new Error('失敗');
    expect(r.value).toMatchObject({ question: 'ui', count: 2, prompt: 'もっと' });
    expect(r.value.sheet?.answers.ui?.value).toBe('a');
    const bare = parseMoreBody(s, { question: 'ui', count: 1 }, NOW);
    expect(bare.ok && bare.value).toMatchObject({ prompt: '', sheet: undefined });
    for (const count of [0, 4, 1.5, '2']) expect(parseMoreBody(s, { question: 'ui', count }, NOW).ok).toBe(false);
    expect(parseMoreBody(s, { count: 1 }, NOW).ok).toBe(false);
  });

  it('state の中の問題は、path に state. を付けて返す', () => {
    const r = parseMoreBody(s, { question: 'ui', count: 1, state: { answers: [] } }, NOW);
    expect(r.ok === false && r.errors[0]?.path).toBe('state.answers');
  });
});

describe('parseApplyInput（apply の標準入力）', () => {
  const messages = (raw: unknown): string[] => {
    const r = parseApplyInput(raw);
    return r.ok ? [] : r.errors.map((e) => `${e.path}|${e.message}`);
  };

  it('正しい返信は、Reply になる（close: true は、メッセージなしの終了）', () => {
    const r = parseApplyInput({
      round: 2,
      append: [{ title: 't', questions: [] }],
      addOptions: [{ question: 'ui', options: [{ id: 'c' }] }],
      close: true,
    });
    expect(r.ok && r.value).toEqual({
      round: 2,
      append: [{ title: 't', questions: [] }],
      addOptions: [{ question: 'ui', options: [{ id: 'c' }] }],
      close: { message: '' },
    });
    expect(parseApplyInput({ declineMore: '  案を作れません  ' }).ok).toBe(true);
    const only = parseApplyInput({ round: 1, message: '  追加の質問は、ありません  ' });
    expect(only.ok && only.value).toEqual({ round: 1, message: '追加の質問は、ありません' });
    const closed = parseApplyInput({ close: { message: 'ありがとう' } });
    expect(closed.ok && closed.value.close).toEqual({ message: 'ありがとう' });
  });

  it('未知のキー・オブジェクトでない入力・round・append・close の形を、日本語で断る', () => {
    expect(messages({ round: 1, extra: 1 })).toEqual([
      '|未知のキーです: extra（使えるのは round・append・addOptions・declineMore・message・close です）',
    ]);
    expect(messages([])[0]).toContain('JSON のオブジェクト');
    expect(messages({ round: 1.5 })[0]).toContain('round は、整数にしてください');
    expect(messages({ append: [] })[0]).toContain('append は、節');
    expect(messages({ append: ['x'] })[0]).toContain('節のオブジェクト');
    expect(messages({ close: 'yes' })[0]).toContain('close は');
    expect(messages({ close: { message: 1 } })[0]).toContain('close は');
    expect(messages({ declineMore: '' })[0]).toContain('declineMore');
    expect(messages({ message: '' })[0]).toContain('message は、空にできません');
    expect(messages({ message: 1 })[0]).toContain('message は');
    expect(messages({ addOptions: [{ question: 'ui', options: [] }] })[0]).toContain('addOptions');
    expect(messages({ addOptions: [{ options: [{}] }] }).length).toBeGreaterThan(0);
  });
});

describe('parseCloseBody', () => {
  it('本文は省略できる', () => {
    expect(parseCloseBody({})).toEqual({ ok: true, value: { message: '' } });
    expect(parseCloseBody({ message: '終わります' })).toEqual({ ok: true, value: { message: '終わります' } });
    expect(parseCloseBody({ message: 1 }).ok).toBe(false);
  });
});

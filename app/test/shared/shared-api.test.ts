// 画面・サーバー・CLI が共有する、純粋な部品（進めない理由・聞き直しの定義・CSV の符号化・条件の参照・答える質問か）。
import { describe, expect, test } from 'vitest';
import {
  blockingProblemOf,
  buildAnswersDoc,
  computeVisible,
  conditionRefs,
  emptySheet,
  encodeCsv,
  followupDefinition,
  isAiOnlyKey,
  isAnswerable,
  missingRequired,
  parseSurvey,
  questionIndex,
  SURVEY_ID_MAX,
} from '../../src/shared';
import { qid, sheetOf, surveyOf } from './builders';

const form = surveyOf({
  id: 'form',
  title: '形式',
  questions: [
    { id: 'note', type: 'info', title: '説明' },
    { id: 'need', type: 'text', title: '必須', required: true },
    { id: 'mail', type: 'text', title: 'メール', inputType: 'email' },
    { id: 'many', type: 'multi', title: '複数', min: 2, options: ['A', 'B', 'C'] },
    { id: 'hidden', type: 'text', title: '隠れる', required: true, showIf: { q: 'need', is: 'secret' } },
  ],
});
const q = (id: string) => {
  const found = questionIndex(form).get(id);
  if (!found) throw new Error(id);
  return found;
};

describe('blockingProblemOf（「次へ」「完了」が止まる理由）', () => {
  test('必須の質問は、空でも途中でも止める', () => {
    expect(blockingProblemOf(q('need'), undefined)).toBe('答えてください');
    expect(blockingProblemOf(q('need'), { value: '  ' })).toBe('答えてください');
    expect(blockingProblemOf(q('need'), { value: 'ok' })).toBeNull();
  });

  test('必須でない質問は、空も、誤りでない途中も進める。入力の形の誤りは止める', () => {
    expect(blockingProblemOf(q('mail'), undefined)).toBeNull();
    expect(blockingProblemOf(q('many'), { value: ['o1'] })).toBeNull();
    expect(blockingProblemOf(q('mail'), { value: 'xxx' })).toContain('メールアドレス');
    expect(blockingProblemOf(q('mail'), { value: 'xxx', pass: 'unknown' })).toBeNull();
  });

  test('missingRequired は、表示中の必須で満たされていない質問だけ（info・隠れた質問・必須でない質問は入らない）', () => {
    const sheet = sheetOf({ mail: { value: 'xxx' } });
    const visible = computeVisible(form, sheet);
    expect(missingRequired(form, visible, sheet.answers)).toEqual(['need']);
    const done = sheetOf({ need: { value: 'secret' } });
    expect(missingRequired(form, computeVisible(form, done), done.answers)).toEqual(['hidden']);
    const skipped = sheetOf({ need: { pass: 'declined' } });
    expect(missingRequired(form, computeVisible(form, skipped), skipped.answers)).toEqual([]);
  });
});

describe('isAnswerable・questionIndex', () => {
  test('info 以外が答える質問。索引は info も引け、同じ定義には同じものを返す', () => {
    expect(form.questions.filter(isAnswerable).map((x) => x.id)).toEqual(['need', 'mail', 'many', 'hidden']);
    expect(questionIndex(form).get('note')?.type).toBe('info');
    expect(questionIndex(form).get('nope')).toBeUndefined();
    expect(questionIndex(form)).toBe(questionIndex(form));
  });
});

describe('conditionRefs', () => {
  const surveyWith = (showIf: unknown) =>
    surveyOf({
      id: 'c',
      title: 'c',
      questions: [
        { id: 'a', type: 'text', title: 'a' },
        { id: 'b', type: 'text', title: 'b' },
        { id: 'c', type: 'text', title: 'c', showIf },
      ],
    }).questions[2]?.showIf;

  test('all・any・not・配列の中の参照を、重複なしで集める', () => {
    const cond = surveyWith({
      all: [{ q: 'a', answered: true }, { not: { q: 'b', is: 'x' } }, [{ any: [{ q: 'a', is: 'y' }] }]],
    });
    expect(conditionRefs(cond)).toEqual([qid('a'), qid('b')]);
    expect(conditionRefs(undefined)).toEqual([]);
  });
});

describe('isAiOnlyKey', () => {
  test('intent・purpose・audience・notes と、_ で始まるキー', () => {
    for (const key of ['intent', 'purpose', 'audience', 'notes', '_memo']) expect(isAiOnlyKey(key)).toBe(true);
    for (const key of ['title', 'id', 'note']) expect(isAiOnlyKey(key)).toBe(false);
  });
});

describe('encodeCsv', () => {
  test('BOM・CRLF。`,` `"` 改行を含むセルだけ、`"` で囲む', () => {
    expect(
      encodeCsv([
        ['a', 'b,c'],
        ['d"e', 'f\ng'],
      ]),
    ).toBe('\ufeffa,"b,c"\r\n"d""e","f\ng"\r\n');
  });

  test("数式に見えるセルは、`'` を付けて無害化する（表計算で実行されない）。数・電話番号の形は、そのまま", () => {
    const cell = (s: string) =>
      encodeCsv([[s]])
        .slice(1)
        .trimEnd();
    for (const danger of ['=HYPERLINK("http://x","y")', '@SUM(A1)', '+cmd|calc', '-cmd|calc', '\tx', '=1+1']) {
      expect(cell(danger).replace(/^"/, '').startsWith("'")).toBe(true);
    }
    for (const safe of ['-5', '-3.2', '+81 3-1234-5678', '+81(3)1234', '普通の文', 'a=b']) {
      expect(cell(safe)).toBe(safe);
    }
  });
});

describe('followupDefinition', () => {
  const raw = {
    id: 'demo',
    title: 'デモ',
    description: '説明',
    intent: '意図',
    estimateMinutes: 3,
    sections: [
      {
        id: 'a',
        title: 'A',
        round: 1,
        questions: [
          { id: 'intro', type: 'info', title: 'はじめに' },
          { id: 'q1', type: 'single', title: '1', options: ['x', 'y'] },
          { id: 'q2', type: 'text', title: '2', showIf: { q: 'q1', is: 'o1' } },
          { id: 'q4', type: 'text', title: '4', showIf: { q: 'q2', answered: false } },
        ],
      },
      {
        id: 'b',
        title: 'B',
        showIf: { q: 'q1', is: 'o1' },
        questions: [{ id: 'q5', type: 'text', title: '5' }],
      },
      { id: 'c', title: 'C', questions: [{ id: 'q6', type: 'text', title: '6' }] },
    ],
  };
  const survey = surveyOf(raw);
  const docOf = (answers: Parameters<typeof sheetOf>[0]) =>
    buildAnswersDoc(survey, sheetOf(answers), { now: '2026-01-01T00:00:00.000Z' });

  test('答えが空の質問だけを、次の round の定義にする（残さない質問を参照する showIf は外す）', () => {
    const f = followupDefinition(raw, survey, docOf({ q1: { value: 'o1' }, q6: { value: 'ok' } }));
    expect(f).toMatchObject({ id: 'demo-r2', round: 2, parent: { id: 'demo', round: 1 }, ids: ['q2', 'q4', 'q5'] });
    expect(f?.answered).toBe(2);
    expect(f?.definition.sections).toEqual([
      {
        id: 'a',
        title: 'A',
        questions: [
          { id: 'q2', type: 'text', title: '2' },
          { id: 'q4', type: 'text', title: '4', showIf: { q: 'q2', answered: false } },
        ],
      },
      { id: 'b', title: 'B', questions: [{ id: 'q5', type: 'text', title: '5' }] },
    ]);
    expect(f?.definition).not.toHaveProperty('estimateMinutes');
    expect(f?.definition.description).toContain('説明');
    expect(f?.definition.intent).toBe('意図');
    expect(parseSurvey(f?.definition).ok).toBe(true);
  });

  test('隠れた質問は聞き直さない。すべてに答えがあれば null', () => {
    const f = followupDefinition(raw, survey, docOf({ q1: { value: 'o2' } }));
    expect(f?.ids).toEqual(['q4', 'q6']);
    const all = docOf({ q1: { value: 'o2' }, q4: { value: 'a' }, q6: { value: 'ok' } });
    expect(followupDefinition(raw, survey, all)).toBeNull();
  });

  test('id は、-rN をつけて、最大の文字数に収める', () => {
    const long = { ...raw, id: 'x'.repeat(SURVEY_ID_MAX) };
    const longSurvey = surveyOf(long);
    const next = followupDefinition(long, longSurvey, buildAnswersDoc(longSurvey, emptySheet(), { now: 'x' }));
    expect(next?.id).toBe(`${'x'.repeat(SURVEY_ID_MAX - 3)}-r2`);
    expect(next?.id).toHaveLength(SURVEY_ID_MAX);
  });
});

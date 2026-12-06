// 集計 `aggregate`（質問の種類ごと）。`oshiete collect` と同じ集計を共有するので、ここでは、ホスト型の平らな形と、種類ごとの数え方を確かめる。
import { describe, expect, it } from 'vitest';
import type { Answer } from '../../src/shared';
import { type Aggregate, aggregate, buildAnswersDoc, tallyQuestions } from '../../src/shared';
import { demoSurvey } from '../support/demo-survey';
import { compareSurvey, qid, sheetOf, surveyOf } from './builders';

const survey = surveyOf(demoSurvey());

const doc = (answers: Record<string, Answer>, finished = true) =>
  buildAnswersDoc(survey, sheetOf(answers, { finished }), { now: '2026-12-06T00:00:00.000Z' });

const rows = (...answerSets: Record<string, Answer>[]) => answerSets.map((a, i) => ({ who: `r${i + 1}`, doc: doc(a) }));

const byId = (list: readonly Aggregate[], id: string): Aggregate => {
  const found = list.find((a) => a.id === id);
  if (!found) throw new Error(`${id} がありません`);
  return found;
};

describe('aggregate', () => {
  const result = aggregate(
    survey,
    rows(
      {
        tool: { value: 'excel', comment: 'いつも使う' },
        pain: { value: ['double', 'lost'] },
        load: { value: 4 },
        memo: { value: '一行目\n二行目' },
        rk: { value: ['o1', 'o2', 'o3'] },
        mx: { value: { r1: 'c1', r2: 'c2' } },
        al: { value: { o1: 70, o2: 30 } },
        num: { value: 3 },
      },
      {
        tool: { value: 'paper' },
        pain: { value: ['double'] },
        load: { value: 1 },
        memo: { pass: 'declined' },
        rk: { value: ['o3', 'o1', 'o2'] },
        mx: { value: { r1: 'c1', r2: 'c1' } },
        al: { value: { o1: 50, o2: 50 } },
        num: { value: 8 },
      },
      { tool: { pass: 'unknown' }, load: { value: 5 }, num: { value: 5 } },
    ),
  );

  it('info を含めず、答える質問を、定義の順に並べる。n と状態ごとの人数を持つ', () => {
    expect(result.map((r) => r.id)).toEqual(['tool', 'pain', 'load', 'memo', 'rk', 'mx', 'al', 'num']);
    expect(byId(result, 'tool')).toMatchObject({
      type: 'single',
      n: 2,
      statuses: { answered: 2, unknown: 1, declined: 0, unanswered: 0 },
    });
    expect(byId(result, 'memo').statuses).toMatchObject({ answered: 1, declined: 1, unanswered: 1 });
  });

  it('single・multi：選択肢ごとの人数と割合（選ばれなかった選択肢は 0 人）。補足は texts', () => {
    const tool = byId(result, 'tool');
    const options = tool.options as { id: string; count: number; percent: number }[];
    expect(options.map((o) => [o.id, o.count, o.percent])).toEqual([
      ['excel', 1, 50],
      ['paper', 1, 50],
      ['other', 0, 0],
    ]);
    expect(tool.texts).toEqual([{ respondent: 'r1', kind: 'comment', text: 'いつも使う' }]);
    const pain = (byId(result, 'pain').options as { id: string; count: number }[]).map((o) => [o.id, o.count]);
    expect(pain).toEqual([
      ['double', 2],
      ['lost', 1],
      ['miss', 0],
    ]);
  });

  it('scale・number：平均・中央値・最小・最大（scale は分布も）', () => {
    expect(byId(result, 'load')).toMatchObject({
      n: 3,
      average: 3.33,
      median: 4,
      min: 1,
      max: 5,
      distribution: { '1': 1, '2': 0, '4': 1, '5': 1 },
    });
    expect(byId(result, 'num')).toMatchObject({ n: 3, average: 5.33, median: 5, min: 3, max: 8 });
    const even = aggregate(survey, rows({ num: { value: 2 } }, { num: { value: 10 } }));
    expect(byId(even, 'num')).toMatchObject({ median: 6 });
    expect(byId(aggregate(survey, rows({})), 'num')).toMatchObject({
      n: 0,
      average: null,
      median: null,
      min: null,
      max: null,
    });
  });

  it('rank：平均順位と 1 位の人数', () => {
    const rk = byId(result, 'rk').options as { id: string; first: number; averageRank: number }[];
    expect(rk.map((o) => [o.id, o.first, o.averageRank])).toEqual([
      ['o1', 1, 1.5],
      ['o2', 0, 2.5],
      ['o3', 1, 2],
    ]);
  });

  it('matrix：行 × 列の人数。allocate：選択肢ごとの平均配分', () => {
    const mx = byId(result, 'mx').rows as { id: string; columns: { id: string; count: number }[] }[];
    expect(mx.map((r) => [r.id, r.columns.map((c) => c.count)])).toEqual([
      ['r1', [2, 0]],
      ['r2', [1, 1]],
    ]);
    const al = byId(result, 'al');
    expect(al.unit).toBeDefined();
    expect((al.options as { average: number }[]).map((o) => o.average)).toEqual([60, 40]);
  });

  it('text：回答の一覧（回答者のラベルつき・複数行はそのまま）。答えなかった人は入らない', () => {
    expect(byId(result, 'memo').texts).toEqual([{ respondent: 'r1', kind: 'answer', text: '一行目\n二行目' }]);
  });
});

describe('aggregate：compare・date・list', () => {
  it('compare：案ごとの人数と、選ばなかった人の意見・ピンも一覧', () => {
    const deck = surveyOf(compareSurvey());
    const docOf = (answer: Answer) =>
      buildAnswersDoc(deck, sheetOf({ ui: answer }, { finished: true }), { now: 'now' });
    const [a, b, c] = [
      docOf({ value: 'a', notes: { a: '良い', b: '古い' } }),
      docOf({
        value: 'b',
        pins: [{ opt: 'a' as never, block: 0, x: 10 as never, y: 20 as never, text: 'ここが気になる' }],
      }),
      docOf({ value: 'a' }),
    ];
    if (!a || !b || !c) throw new Error('doc');
    const [ui] = aggregate(deck, [
      { who: 'p1', doc: a },
      { who: 'p2', doc: b },
      { who: 'p3', doc: c },
    ]);
    expect(((ui?.options ?? []) as { id: string; count: number }[]).map((o) => [o.id, o.count])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    expect(ui?.notes).toEqual([
      { respondent: 'p1', option: { id: 'a', label: '案 A' }, text: '良い' },
      { respondent: 'p1', option: { id: 'b', label: '案 B' }, text: '古い' },
    ]);
    expect(ui?.pins).toMatchObject([
      { respondent: 'p2', option: { id: 'a', label: '案 A' }, text: 'ここが気になる', x: 10, y: 20 },
    ]);
  });

  it('date は、昇順の値の一覧。list は、一覧の文字', () => {
    const s = surveyOf({
      id: 'mixed',
      title: '混在',
      questions: [
        { id: 'when', type: 'date', title: 'いつ' },
        { id: 'items', type: 'list', title: '項目', min: 1 },
        { id: 'intro', type: 'info', title: '説明', body: 'x' },
      ],
    });
    const d = (answers: Record<string, Answer>) => ({
      who: 'x',
      doc: buildAnswersDoc(s, sheetOf(answers, { finished: true }), { now: 'now' }),
    });
    const out = aggregate(s, [
      d({ when: { value: '2026-12-31' }, items: { value: ['a', 'b'] } }),
      d({ when: { value: '2026-01-02' } }),
    ]);
    expect(out.map((o) => o.id)).toEqual(['when', 'items']);
    expect(byId(out, 'when').values).toEqual(['2026-01-02', '2026-12-31']);
    expect(byId(out, 'items').texts).toHaveLength(1);
  });

  it('定義にない質問の回答は、警告にして、集計しない（collect と同じ）', () => {
    const other = surveyOf({ id: 'o', title: 'o', questions: [{ id: 'extra', type: 'text', title: 'extra' }] });
    const stray = buildAnswersDoc(other, sheetOf({ extra: { value: 'x' } }), { now: 'now' });
    const { questions, warnings } = tallyQuestions(survey, [{ who: 'p', doc: stray }]);
    expect(questions.every((q) => q.counts.n === 0)).toBe(true);
    expect(warnings).toEqual(['定義にない質問の回答は、集計していません: extra']);
    expect(qid('extra')).toBe('extra');
  });
});

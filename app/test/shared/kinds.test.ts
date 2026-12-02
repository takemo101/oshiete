// 種類ごとの正規化（選んだ id・配分・順位）：状態・理由・文字・書き出す値が、同じ正規化から作られる。
import { describe, expect, test } from 'vitest';
import { answerText, buildAnswersDoc, problemOf, statusOf } from '../../src/shared';
import { sheetOf, surveyOf } from './builders';

const survey = surveyOf({
  id: 'norm',
  title: '正規化',
  questions: [
    { id: 'many', type: 'multi', title: '複数', min: 2, options: ['A', 'B', 'C'] },
    { id: 'alloc', type: 'allocate', title: '配分', total: 100, step: 10, options: ['A', 'B'] },
    { id: 'order', type: 'rank', title: '順位', options: ['A', 'B', 'C'] },
  ],
});
const q = (id: string) => {
  const found = survey.questions.find((x) => x.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe('multi', () => {
  test('選択肢にない id は数えない：状態も理由も、選べた数で判定する', () => {
    const a = { value: ['o1', 'zzz'] };
    expect(statusOf(q('many'), a)).toBe('partial');
    expect(problemOf(q('many'), a)).toBe('2 個以上、選んでください');
    expect(statusOf(q('many'), { value: ['o1', 'o2', 'zzz'] })).toBe('answered');
  });
});

describe('allocate', () => {
  test('負の数は配分に数えない：合計は 0 より大きい配分だけ（状態と書き出す値が食い違わない）', () => {
    const a = { value: { o1: 110, o2: -10 } };
    expect(statusOf(q('alloc'), a)).toBe('partial');
    expect(problemOf(q('alloc'), a)).toContain('いま 110%');
    const entry = buildAnswersDoc(survey, sheetOf({ alloc: a }), { now: 'x' }).answers[1];
    expect(entry).toMatchObject({ status: 'partial', value: { o1: 110 }, text: 'A：110%' });
    expect(statusOf(q('alloc'), { value: { o1: 60, o2: 40 } })).toBe('answered');
    expect(statusOf(q('alloc'), { value: { o1: -5 } })).toBe('unanswered');
  });
});

describe('rank', () => {
  test('文字も、書き出す値と同じ（重複は 1 回、選択肢にない id は除く）', () => {
    const a = { value: ['o1', 'o1', 'zzz', 'o2'] };
    expect(answerText(q('order'), a)).toBe('1. A\n2. B');
    const entry = buildAnswersDoc(survey, sheetOf({ order: a }), { now: 'x' }).answers[2];
    expect(entry).toMatchObject({ value: ['o1', 'o2'], text: '1. A\n2. B' });
  });
});

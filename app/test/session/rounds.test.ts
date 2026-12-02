// Rounds の不変条件：「別の案を見たい」の未処理は、同時に 1 つの質問だけ（呼び出し元に頼らず、Rounds が拒む）。
import { describe, expect, it } from 'vitest';
import { buildAnswersDoc, emptySheet, Rounds } from '../../src/shared';
import { qid, surveyOf } from '../shared/builders';

const NOW = '2026-01-01T00:00:00.000Z';
const doc = buildAnswersDoc(
  surveyOf({ id: 's', title: 't', questions: [{ id: 'a', type: 'text', title: 'a' }] }),
  emptySheet(),
  { now: NOW },
);
const ask = (question: string) => ({ question: qid(question), count: 1, prompt: '' });

describe('Rounds.more', () => {
  it('同じ質問の未処理の依頼は更新し、別の質問の依頼は、未処理がある間は断る', () => {
    const first = Rounds.none.more(ask('a'), doc, NOW);
    if (!first.ok) throw new Error('失敗');
    const again = first.value.rounds.more({ ...ask('a'), count: 2 }, doc, NOW);
    if (!again.ok) throw new Error('失敗');
    expect(again.value.rounds.length).toBe(1);
    expect(again.value.round).toMatchObject({ n: 1, count: 2 });

    const other = first.value.rounds.more(ask('b'), doc, NOW);
    expect(other).toEqual({ ok: false, errors: [{ kind: 'more-pending', question: 'a' }] });

    const done = first.value.rounds.apply(1, NOW).more(ask('b'), doc, NOW);
    expect(done.ok && done.value.round.n).toBe(2);
  });

  it('未処理の送信は 1 つだけ（再送信は、それを更新する）。処理済みのあとの送信は、新しい往復', () => {
    const one = Rounds.none.submit(doc, NOW);
    const two = one.rounds.submit(doc, NOW);
    expect(two.rounds.length).toBe(1);
    const asked = two.rounds.more(ask('a'), doc, NOW);
    if (!asked.ok) throw new Error('失敗');
    const third = asked.value.rounds.submit(doc, NOW);
    expect(third.rounds.length).toBe(2);
    expect(third.rounds.pendingSubmits().map((r) => r.n)).toEqual([1]);
    expect(third.rounds.apply(1, NOW).submit(doc, NOW).round.n).toBe(3);
  });
});

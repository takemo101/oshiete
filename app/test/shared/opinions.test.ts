// compare の「案ごとの意見・ピン」の絞り込みは、画面からの保存（PUT state）・回答ファイルの取り込み・書き出しで、同じ結果になる。
import { describe, expect, test } from 'vitest';
import {
  adoptAnswers,
  buildAnswersDoc,
  importAnswers,
  type Pin,
  parseAnswersDoc,
  parseStateBody,
} from '../../src/shared';
import { compareSurvey, sheetOf, surveyOf } from './builders';

const NOW = '2026-01-01T00:00:00.000Z';
const survey = surveyOf(compareSurvey());

// 案 A は 3 つのプレビュー（画像・画像・図）、案 B は 1 つ
const pins = [
  { opt: 'a', block: 2, x: 12.34, y: 200, text: '  図が細かい  ' },
  { opt: 'a', block: 5, x: 1, y: 1, text: '画像がない（範囲外）' },
  { opt: 'b', block: 1, x: 1, y: 1, text: '案 B の 2 つ目はない' },
  { opt: 'zzz', block: 0, x: 1, y: 1, text: '知らない案' },
  { opt: 'a', block: 0, x: 1, y: 1, text: '   ' },
];
const notes = { a: '  良い  ', b: '   ', zzz: '知らない案' };
const kept = {
  notes: { a: '良い' },
  pins: [{ opt: 'a', block: 2, x: 12.3, y: 100, text: '図が細かい' }],
};

describe('compare の意見・ピンの絞り込み', () => {
  test('PUT state：定義にある案・画像の、空でない意見・ピンだけ残る', () => {
    const r = parseStateBody(survey, { answers: { ui: { notes, pins } } }, NOW);
    expect(r.ok && r.value.answers.ui).toEqual(kept);
  });

  test('回答ファイルの取り込みも、同じ結果になる（範囲外の画像のピン・空のピンを残さない）', () => {
    const doc = parseAnswersDoc({
      format: 'oshiete.answers/1',
      survey: { id: 'deck' },
      answers: [
        {
          id: 'ui',
          type: 'compare',
          question: 'q',
          status: 'unanswered',
          notes,
          pins: pins.map((p) => ({ ...p, where: '案' })),
        },
      ],
    });
    if (!doc.ok) throw new Error(doc.errors.join());
    expect(importAnswers(survey, doc.value).sheet.answers.ui).toEqual(kept);
  });

  test('書き出しと、定義更新時の引き継ぎも、同じ結果になる', () => {
    const sheet = sheetOf({ ui: { notes, pins: pins as unknown as Pin[] } });
    const entry = buildAnswersDoc(survey, sheet, { now: NOW }).answers[0];
    expect(entry?.notes).toEqual(kept.notes);
    expect(entry?.pins).toEqual([{ ...kept.pins[0], where: '案 A・図' }]);
    expect(adoptAnswers(survey, sheet).answers.ui).toEqual(kept);
  });

  test('ピンは 50 個まで（残るピンを数えてから）', () => {
    const many = [
      { opt: 'a', block: 9, x: 1, y: 1, text: '捨てる' },
      ...Array.from({ length: 60 }, (_, i) => ({ opt: 'a', block: 0, x: 1, y: 1, text: `p${i}` })),
    ];
    const r = parseStateBody(survey, { answers: { ui: { pins: many } } }, NOW);
    expect(r.ok && r.value.answers.ui?.pins).toHaveLength(50);
    expect(r.ok && r.value.answers.ui?.pins?.[49]?.text).toBe('p49');
  });
});

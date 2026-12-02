// 入力の形の誤り（invalid）：メール・電話・URL・範囲外は、回答済みに数えない。空欄・「わからない」は、誤りではない。
import { describe, expect, test } from 'vitest';
import {
  buildAnswersDoc,
  importAnswers,
  invalidOf,
  parseAnswersFile,
  progressOf,
  statusOf,
  toAnswersFile,
} from '../../src/shared';
import { qid, sheetOf, surveyOf } from './builders';

const survey = surveyOf({
  id: 'form',
  title: '形式',
  sections: [
    {
      title: '連絡先',
      questions: [
        { id: 'mail', type: 'text', title: 'メール', inputType: 'email' },
        { id: 'tel', type: 'text', title: '電話', inputType: 'tel' },
        { id: 'url', type: 'text', title: 'URL', inputType: 'url' },
        { id: 'plain', type: 'text', title: '自由', minLength: 5 },
        { id: 'num', type: 'number', title: '人数', min: 1, max: 500, unit: '人' },
        { id: 'big', type: 'number', title: '上限だけ', max: 10 },
      ],
    },
  ],
});
const q = (id: string) => {
  const found = survey.questions.find((x) => x.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe('text の inputType', () => {
  test.each([
    ['mail', 'name@example.com', true],
    ['mail', '  name@example.com  ', true],
    ['mail', 'name@example', false],
    ['mail', 'name example.com', false],
    ['mail', '@example.com', false],
    ['mail', 'a@b@c.com', false],
    ['tel', '03-1234-5678', true],
    ['tel', '+81 (3) 1234 5678', true],
    ['tel', '1234567', true],
    ['tel', '123456', false],
    ['tel', '03-1234-abcd', false],
    ['url', 'https://example.com/a?b=1', true],
    ['url', 'http://example.com', true],
    ['url', 'example.com', false],
    ['url', 'ftp://example.com', false],
    ['url', 'javascript:alert(1)', false],
    ['url', 'http://', false],
  ])('%s: 「%s」は、形が正しい＝%s', (id, value, fits) => {
    expect(invalidOf(q(id), { value }) === null).toBe(fits);
    expect(statusOf(q(id), { value })).toBe(fits ? 'answered' : 'partial');
  });

  test('空欄・空白だけは、誤りではなく、未回答', () => {
    expect(invalidOf(q('mail'), undefined)).toBeNull();
    expect(invalidOf(q('mail'), { value: '   ' })).toBeNull();
    expect(statusOf(q('mail'), { value: '   ' })).toBe('unanswered');
  });

  test('「わからない」「答えたくない」は、値が残っていても誤りではない', () => {
    expect(invalidOf(q('mail'), { value: 'xxx', pass: 'unknown' })).toBeNull();
    expect(statusOf(q('mail'), { value: 'xxx', pass: 'declined' })).toBe('declined');
  });

  test('inputType のない text は、何を書いても誤りではない（minLength は、誤りではなく、途中）', () => {
    expect(invalidOf(q('plain'), { value: 'a' })).toBeNull();
    expect(statusOf(q('plain'), { value: 'a' })).toBe('partial');
    expect(invalidOf(q('plain'), { value: 'abcdef' })).toBeNull();
  });

  test('理由は、日本語で、形を示す', () => {
    expect(invalidOf(q('mail'), { value: 'x' })).toContain('name@example.com');
  });
});

describe('number の範囲', () => {
  test('範囲外は、誤り（途中）。範囲内・空は、誤りではない', () => {
    expect(invalidOf(q('num'), { value: 0 })).toBe('1〜500 人 の範囲で入力してください');
    expect(invalidOf(q('num'), { value: 501 })).not.toBeNull();
    expect(statusOf(q('num'), { value: 501 })).toBe('partial');
    expect(invalidOf(q('num'), { value: 500 })).toBeNull();
    expect(statusOf(q('num'), { value: 1 })).toBe('answered');
    expect(invalidOf(q('num'), undefined)).toBeNull();
    expect(invalidOf(q('big'), { value: 11 })).toBe('10 以下で入力してください');
  });
});

describe('進み具合と書き出し', () => {
  const sheet = sheetOf({ mail: { value: 'xxx' }, tel: { value: '03-1234-5678' }, num: { value: 9999 } });

  test('誤りのある回答は、答えた数に入らず、途中の数に入る', () => {
    expect(progressOf(survey, sheet)).toEqual({ answered: 1, partial: 2, total: 6, requiredMissing: 0 });
  });

  test('回答ファイルに、誤りの理由が入り、.md に「入力の誤り」と出る', () => {
    const doc = buildAnswersDoc(survey, sheet, { now: '2026-01-01T00:00:00.000Z' });
    const mail = doc.answers.find((e) => e.id === 'mail');
    expect(mail?.status).toBe('partial');
    expect(mail?.invalid).toContain('メールアドレス');
    expect(doc.answers.find((e) => e.id === 'tel')?.invalid).toBeUndefined();
    const file = toAnswersFile(survey, doc);
    expect(file).toContain('（入力の誤り：メールアドレスの形式');
    expect(file).not.toContain('（途中の回答）');
  });

  test('書き出した回答ファイルを読み戻せる（誤りは、読み込んだあとも、誤りのまま）', () => {
    const doc = buildAnswersDoc(survey, sheet, { now: '2026-01-01T00:00:00.000Z' });
    const parsed = parseAnswersFile(toAnswersFile(survey, doc));
    if (!parsed.ok) throw new Error(parsed.errors.join());
    expect(parsed.value.answers.find((e) => e.id === 'mail')?.invalid).toBe(doc.answers[0]?.invalid);
    const imported = importAnswers(survey, parsed.value);
    expect(imported.sheet.answers.mail).toEqual({ value: 'xxx' });
    expect(statusOf(q('mail'), imported.sheet.answers.mail)).toBe('partial');
  });

  test('古い回答ファイル（invalid のないもの）も読める', () => {
    const old = JSON.stringify({
      format: 'oshiete.answers/1',
      survey: { id: 'form' },
      answers: [{ id: 'mail', type: 'text', question: 'メール', status: 'partial', value: 'xxx', text: 'xxx' }],
    });
    const parsed = parseAnswersFile(old);
    if (!parsed.ok) throw new Error(parsed.errors.join());
    expect(parsed.value.answers[0]?.invalid).toBeUndefined();
    expect(importAnswers(survey, parsed.value).sheet.answers[qid('mail')]).toEqual({ value: 'xxx' });
  });
});

import { describe, expect, test } from 'vitest';
import {
  adoptAnswers,
  answerText,
  buildAnswersDoc,
  emptySheet,
  hasAnyAnswer,
  importAnswers,
  type Pin,
  parseAnswersFile,
  pinWhere,
  problemOf,
  progressOf,
  statusOf,
  toAnswersFile,
  toCSV,
  toMarkdown,
  withAnswer,
  withFinished,
  withPass,
  withRespondent,
} from '../../src/shared';
import { baseSurvey, compareSurvey, qid, sheetOf, surveyOf } from './builders';

const NOW = '2026-01-01T00:00:00.000Z';

const withMore = () => {
  const raw = baseSurvey();
  raw.sections[0].questions.push(
    { id: 'alloc', type: 'allocate', title: '配分', total: 100, step: 10, options: ['a', 'b'] },
    { id: 'mx', type: 'matrix', title: '評価', rows: ['速さ', '見た目'], columns: ['悪い', '良い'] },
    { id: 'rk', type: 'rank', title: '順位', top: 2, options: ['a', 'b', 'c'] },
  );
  return surveyOf(raw);
};

describe('回答の状態', () => {
  const survey = withMore();
  const q = (id: string) => {
    const found = survey.questions.find((x) => x.id === id);
    if (!found) throw new Error(id);
    return found;
  };

  test('「その他」の本文なし・multi の min 未満・合計不一致は partial。pass は pass が優先', () => {
    expect(statusOf(q('freq'), { value: 'x' })).toBe('partial');
    expect(statusOf(q('freq'), { value: 'x', other: 'たまに' })).toBe('answered');
    expect(statusOf(q('feat'), { value: [] })).toBe('unanswered');
    expect(statusOf(q('alloc'), { value: { o1: 60 } })).toBe('partial');
    expect(statusOf(q('alloc'), { value: { o1: 60, o2: 40 } })).toBe('answered');
    expect(statusOf(q('mx'), { value: { o1: 'o2' } })).toBe('partial');
    expect(statusOf(q('rk'), { value: ['o1'] })).toBe('partial');
    expect(statusOf(q('rk'), { value: ['o1', 'o3'] })).toBe('answered');
    expect(statusOf(q('sat'), { value: 9 })).toBe('unanswered');
    expect(statusOf(q('freq'), { value: 'o1', pass: 'unknown' })).toBe('unknown');
  });

  test('必須の問題：未回答は「答えてください」、途中は理由、pass は問題なし', () => {
    expect(problemOf(q('freq'), undefined)).toBe('答えてください');
    expect(problemOf(q('freq'), { value: 'x' })).toBe('「その他」の内容を書いてください');
    expect(problemOf(q('freq'), { pass: 'declined' })).toBeNull();
    expect(problemOf(q('sat'), undefined)).toBeNull();
    expect(problemOf(q('alloc'), { value: { o1: 10 } })).toBe('合計を 100%にしてください（いま 10%）');
    expect(problemOf(q('rk'), { value: ['o1'] })).toBe('あと 1 個、順位をつけてください（上位 2 個）');
    expect(problemOf(q('mx'), { value: { o1: 'o1' } })).toBe('あと 1 行、答えてください');
  });

  test('進み具合は、表示中の質問だけ。わからない・答えたくない も回答に数える', () => {
    const base = progressOf(survey, emptySheet());
    expect(base).toEqual({ answered: 0, partial: 0, total: 5, requiredMissing: 1 });
    const answered = progressOf(
      survey,
      sheetOf({ freq: { value: 'o1' }, feat: { pass: 'unknown' }, sat: { pass: 'declined' } }),
    );
    expect(answered).toEqual({ answered: 3, partial: 0, total: 6, requiredMissing: 0 });
  });

  test('値の文字表現', () => {
    expect(answerText(q('freq'), { value: 'x', other: 'たまに' })).toBe('その他：たまに');
    expect(answerText(q('sat'), { value: 5 })).toBe('5 / 5（満足）');
    expect(answerText(q('rk'), { value: ['o3', 'o1'] })).toBe('1. c\n2. a');
    expect(answerText(q('mx'), { value: { o1: 'o2' } })).toBe('速さ：良い');
    expect(answerText(q('alloc'), { value: { o2: 40, o1: 60 } })).toBe('a：60%\nb：40%');
  });
});

describe('回答シートの操作', () => {
  const id = qid('q1');

  test('不変：元のシートは変わらない。値を入れると pass が外れ、finished は戻る', () => {
    const start = withFinished(emptySheet(), true);
    const passed = withPass(start, id, 'unknown', NOW);
    expect(start.answers).toEqual({});
    expect(passed.answers.q1).toEqual({ pass: 'unknown' });
    expect(passed.finished).toBe(false);
    expect(passed.startedAt).toBe(NOW);
    const valued = withAnswer(passed, id, { value: 'o1' }, NOW);
    expect(valued.answers.q1).toEqual({ value: 'o1' });
    expect(withAnswer(passed, id, { comment: '補足' }, NOW).answers.q1).toEqual({ pass: 'unknown', comment: '補足' });
    expect(withAnswer(passed, id, { value: 'o1', pass: 'declined' }, NOW).answers.q1).toEqual({
      value: 'o1',
      pass: 'declined',
    });
  });

  test('空の値・空白だけの文・undefined は項目を消し、何も残らなければ回答ごと消える', () => {
    const a = withAnswer(emptySheet(), id, { value: ['o1'], other: 'メモ', comment: 'c' }, NOW);
    expect(withAnswer(a, id, { value: [] }, NOW).answers.q1).toEqual({ other: 'メモ', comment: 'c' });
    expect(withAnswer(a, id, { other: '  ', comment: undefined, value: undefined }, NOW).answers).toEqual({});
    expect(withPass(withPass(emptySheet(), id, 'declined', NOW), id, null, NOW).answers).toEqual({});
  });

  test('compare の notes・pins は、値が無くても残る', () => {
    const pin: Pin = { opt: 'a' as Pin['opt'], block: 0, x: 1 as Pin['x'], y: 2 as Pin['y'], text: 'x' };
    const sheet = withAnswer(emptySheet(), id, { notes: { a: '意見', b: '' }, pins: [pin] }, NOW);
    expect(sheet.answers.q1).toEqual({ notes: { a: '意見' }, pins: [pin] });
    expect(withAnswer(sheet, id, { pins: [] }, NOW).answers.q1).toEqual({ notes: { a: '意見' } });
  });

  test('回答者名・何か答えがあるか', () => {
    expect(withRespondent(emptySheet(), '山田').respondent).toBe('山田');
    expect(hasAnyAnswer(emptySheet())).toBe(false);
    expect(hasAnyAnswer(sheetOf({ q1: { comment: '  ' } }))).toBe(false);
    expect(hasAnyAnswer(sheetOf({ q1: { pass: 'unknown' } }))).toBe(true);
    expect(hasAnyAnswer(sheetOf({ q1: { value: 0 } }))).toBe(true);
    expect(hasAnyAnswer(sheetOf({ q1: { other: '他' } }))).toBe(true);
  });
});

describe('回答ファイル', () => {
  test('書き出し：条件で隠れた質問は skipped、必須が残れば partial、pass は値を持たない', () => {
    const survey = surveyOf(baseSurvey());
    const sheet = sheetOf(
      { freq: { value: 'o2' }, sat: { value: 4, comment: 'まあまあ' } },
      { respondent: ' 山田 ', finished: true },
    );
    const doc = buildAnswersDoc(survey, sheet, { hash: 'h', now: NOW });
    expect(doc.format).toBe('oshiete.answers/1');
    expect(doc.status).toBe('complete');
    expect(doc.respondent?.name).toBe('山田');
    expect(doc.answers.find((e) => e.id === 'feat')?.status).toBe('skipped');
    expect(doc.answers.find((e) => e.id === 'sat')?.comment).toBe('まあまあ');
    expect(doc.progress.skipped).toBe(1);
    expect(doc.progress.total).toBe(2);

    const missing = buildAnswersDoc(survey, withFinished(emptySheet(), true), { now: 'x' });
    expect(missing.status).toBe('partial');
    expect(missing.progress.requiredMissing).toBe(1);

    const passed = buildAnswersDoc(survey, sheetOf({ freq: { value: 'o1', pass: 'unknown' } }), { now: 'x' });
    const e = passed.answers.find((x) => x.id === 'freq');
    expect(e?.status).toBe('unknown');
    expect(e && 'value' in e && e.value !== undefined).toBe(false);
  });

  test('.md：選ばなかった選択肢も読めて、末尾の JSON から完全に読み戻せる', () => {
    const raw = baseSurvey();
    raw.sections[0].questions.push(
      { id: 'mx', type: 'matrix', title: '評価', rows: ['速さ', '見た目'], columns: ['悪い', '良い'] },
      { id: 'memo', type: 'text', title: '自由に（``` を含む入力）', multiline: true },
    );
    const survey = surveyOf(raw);
    const sheet = sheetOf(
      {
        freq: { value: 'x', other: 'たまに' },
        sat: { value: 5 },
        mx: { value: { o1: 'o2', o2: 'o1' } },
        memo: { value: '1 行目\n```js\nx\n```\n' },
      },
      { respondent: '山田', finished: true },
    );
    const doc = buildAnswersDoc(survey, sheet, { hash: 'abc', now: NOW });
    const md = toAnswersFile(survey, doc);

    expect(md).toMatch(/- \[ \] 毎日/);
    expect(md).toMatch(/- \[x\] \*\*その他：たまに\*\*/);
    expect(md).toMatch(/\| 速さ \| *\| \*\*●\*\* \|/);
    expect(md).toMatch(/\*\*【5】\*\*/);

    const parsed = parseAnswersFile(md);
    expect(parsed.ok && parsed.value).toEqual(JSON.parse(JSON.stringify(doc)));
    expect(parseAnswersFile(JSON.stringify(doc)).ok, '.json も読める').toBe(true);

    const back = importAnswers(survey, doc, 'abc');
    expect(back.sheet.answers.memo?.value).toBe(doc.answers.find((e) => e.id === 'memo')?.value);
    expect(back.sheet.answers.mx?.value).toEqual({ o1: 'o2', o2: 'o1' });
    expect(back.sheet.answers.freq?.other).toBe('たまに');
    expect(back.sheet.finished).toBe(true);
    expect(back.hashMismatch).toBe(false);
  });

  test('survey が無くても、回答の文字だけで読める .md を書く', () => {
    const survey = surveyOf(baseSurvey());
    const doc = buildAnswersDoc(survey, sheetOf({ freq: { value: 'o1' } }), { now: NOW });
    const md = toMarkdown(undefined, doc);
    expect(md).toContain('### 1. 頻度  `freq`');
    expect(md).toContain('- 毎日');
  });

  test('読み込み：定義にない id・型の違う質問は無視、別アンケートとハッシュ違いは知らせる', () => {
    const survey = surveyOf(baseSurvey());
    const doc = buildAnswersDoc(survey, sheetOf({ freq: { value: 'o1' } }), { hash: 'h1', now: NOW });
    const edited = {
      ...doc,
      survey: { ...doc.survey, id: 'other' },
      answers: [
        ...doc.answers.map((e) => (e.id === 'sat' ? { ...e, type: 'number', value: 3 } : e)),
        { id: 'ghost', type: 'text', question: '?', status: 'answered' as const, value: 'x', text: 'x' },
      ],
    };
    const r = importAnswers(survey, edited, 'h2');
    expect([...r.ignored].sort()).toEqual(['ghost', 'sat']);
    expect(r.surveyMismatch).toBe(true);
    expect(r.hashMismatch).toBe(true);
    expect(r.sheet.answers.freq?.value).toBe('o1');
  });

  test('読めない回答ファイルは、理由つきのエラー', () => {
    const fail = (text: string) => {
      const r = parseAnswersFile(text);
      return r.ok ? null : r.errors.join('');
    };
    expect(fail('ただの文章')).toContain('json oshiete-answers');
    expect(fail('{"format":"x"}')).toContain('回答ファイルではありません');
    expect(fail('{ 壊れた')).toContain('JSON を読めません');
    expect(fail('{"format":"oshiete.answers/1","answers":[{"id":1}]}')).toContain('answers[0]');
    const minimal = parseAnswersFile('{"format":"oshiete.answers/1","answers":[{"id":"q","type":"text"}]}');
    expect(minimal.ok && minimal.value.progress).toEqual({
      total: 1,
      requiredMissing: 0,
      answered: 0,
      unknown: 0,
      declined: 0,
      partial: 0,
      unanswered: 1,
      skipped: 0,
    });
  });

  test('CSV：カンマ・改行・引用符をエスケープし、BOM と CRLF が付く', () => {
    const survey = surveyOf(baseSurvey());
    const doc = buildAnswersDoc(survey, sheetOf({ freq: { value: 'x', other: 'a,"b"\nc' } }), { now: NOW });
    const csv = toCSV(doc);
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv).toMatch(/"その他：a,""b"" \/ c"/);
    expect(csv.split('\r\n')[0]).toBe('\ufeffid,section,question,status,answer,comment,option_notes,pins');
  });

  test('CSV：compare の案ごとの意見とピンが、option_notes・pins の列に入る（案を選ばなくても）', () => {
    const survey = surveyOf(compareSurvey());
    const ui = qid('ui');
    const pin = { opt: 'a', block: 0, x: 62.5, y: 18, text: 'ロゴが小さい\n2 行目' } as unknown as Pin;
    const sheet = withAnswer(emptySheet(), ui, { notes: { b: 'シンプル,すぎる' }, pins: [pin] }, NOW);
    const doc = buildAnswersDoc(survey, sheet, { now: NOW });
    const csv = toCSV(doc, survey).split('\r\n');
    expect(csv[1]).toContain('"案 B：シンプル,すぎる"');
    expect(csv[1]).toContain('#1 案 A・画像 1（左 62.5%・上 18%）：ロゴが小さい / 2 行目');
    // 定義が無いときは、案の id
    expect(toCSV(doc).split('\r\n')[1]).toContain('b：シンプル,すぎる');
  });
});

describe('引き継ぎ（定義が更新されたとき）', () => {
  test('値の形が合うものだけ残す。補足・pass は質問が残る限り残す', () => {
    const survey = surveyOf(baseSurvey());
    const sheet = sheetOf({
      freq: { value: 'ghost', comment: '補足', other: '捨てる' },
      feat: { value: ['o1', 'zzz'], pass: 'unknown' },
      sat: { value: 3, other: 'x' },
      gone: { value: 'x' },
    });
    const adopted = adoptAnswers(survey, sheet);
    expect(adopted.answers).toEqual({
      freq: { comment: '補足' },
      feat: { pass: 'unknown' },
      sat: { value: 3, other: 'x' },
    });
  });

  test('compare：案が残っていれば、値・案ごとの意見・ピンを引き継ぐ', () => {
    const survey = surveyOf(compareSurvey());
    const pin = { opt: 'a', block: 1, x: 10, y: 20, text: '位置' } as unknown as Pin;
    const ghostPin = { ...pin, opt: 'zzz' } as unknown as Pin;
    const adopted = adoptAnswers(
      survey,
      sheetOf({ ui: { value: 'b', notes: { a: '良い', zzz: '消える' }, pins: [pin, ghostPin] } }),
    );
    expect(adopted.answers.ui).toEqual({
      value: 'b',
      notes: { a: '良い' },
      pins: [{ opt: 'a', block: 1, x: 10, y: 20, text: '位置' }],
    });
    expect(adoptAnswers(survey, sheetOf({ ui: { value: 'zzz' } })).answers).toEqual({});
  });
});

describe('compare の回答', () => {
  const survey = surveyOf(compareSurvey());
  const pins = [
    { opt: 'a', block: 1, x: 62.46, y: 18, text: 'ロゴが小さい' },
    { opt: 'a', block: 2, x: 5, y: 5, text: '図が細かい' },
    { opt: 'zzz', block: 0, x: 1, y: 1, text: '無効な案' },
    { opt: 'b', block: 0, x: 1, y: 1, text: '   ' },
  ] as unknown as Pin[];

  test('選ばなくても、案ごとの意見とピンは書き出される。md は選ばなかった案の意見も読める', () => {
    const sheet = sheetOf({ ui: { notes: { b: 'シンプルすぎる', ghost: '無視される' }, pins } });
    const doc = buildAnswersDoc(survey, sheet, { now: 'x' });
    const e = doc.answers[0];
    expect(e?.status).toBe('unanswered');
    expect(e?.notes).toEqual({ b: 'シンプルすぎる' });
    expect(e?.pins).toHaveLength(2);
    expect(e?.pins?.[0]?.where).toBe('案 A・画像 2');
    expect(e?.pins?.[0]?.x).toBe(62.5);
    expect(e?.pins?.[1]?.where).toBe('案 A・図');

    const md = toAnswersFile(survey, doc);
    expect(md).toMatch(/- \[ \] 案 B\n {2}- 意見：シンプルすぎる/);
    expect(md).toMatch(/1\. 【案 A・画像 2（左から 62.5%・上から 18%）】ロゴが小さい/);

    const parsed = parseAnswersFile(md);
    const back = parsed.ok ? importAnswers(survey, parsed.value) : undefined;
    expect(back?.sheet.answers.ui?.notes).toEqual({ b: 'シンプルすぎる' });
    expect(back?.sheet.answers.ui?.pins?.[0]?.text).toBe('ロゴが小さい');
  });

  test('pins は 50 個まで。ピンの位置は 0〜100 に丸める', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      opt: 'a',
      block: 0,
      x: 150,
      y: -3 - i,
      text: `p${i}`,
    })) as unknown as Pin[];
    const doc = buildAnswersDoc(survey, sheetOf({ ui: { pins: many } }), { now: 'x' });
    expect(doc.answers[0]?.pins).toHaveLength(50);
    expect(doc.answers[0]?.pins?.[0]).toMatchObject({ x: 100, y: 0 });
  });

  test('pick の one / multi と、選んだ案の回答', () => {
    const raw = compareSurvey();
    raw.questions.push({ ...raw.questions[0], id: 'ui2', pick: 'multi' });
    const s = surveyOf(raw);
    const [one, multi] = s.questions;
    if (!one || !multi) throw new Error('questions');
    expect(statusOf(one, { value: 'b' })).toBe('answered');
    expect(statusOf(one, { value: 'zzz' })).toBe('unanswered');
    expect(statusOf(multi, { value: ['a', 'b'] })).toBe('answered');
    expect(statusOf(multi, { value: [] })).toBe('unanswered');
    const doc = buildAnswersDoc(s, sheetOf({ ui: { value: 'a' }, ui2: { value: ['b', 'a', 'zzz'] } }), { now: 'x' });
    expect(doc.answers[0]?.text).toBe('案 A');
    expect(doc.answers[1]?.value).toEqual(['b', 'a']);
    expect(doc.answers[1]?.text).toBe('案 B、案 A');
    expect(toMarkdown(s, doc)).toMatch(/- \[x\] \*\*案 A\*\*/);
  });

  test('pinWhere：同じ種類が複数あるときだけ通し番号。案・ブロックがなければ、あるところまで', () => {
    const q = survey.questions[0];
    if (q?.type !== 'compare') throw new Error('compare');
    const at = (opt: string, block: number) => pinWhere(q, { opt: opt as Pin['opt'], block });
    expect(at('a', 0)).toBe('案 A・画像 1');
    expect(at('a', 2)).toBe('案 A・図');
    expect(at('b', 0)).toBe('案 B・説明');
    expect(at('b', 5)).toBe('案 B');
    expect(at('zzz', 0)).toBe('zzz');
  });
});

// 回答の見せ方のモデル（`QuestionKind.view`）：種類ごとに、画面が描くだけの形になる。選択肢の id → ラベルの解決・値の検査は、ここで済む。
// 回答ファイルの形式（`text`・`.md`）は、変えない（別のテストが、ゴールデンファイルで固定している）。
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  type AnswerEntry,
  type AnswerView,
  answerViewOf,
  buildAnswersDoc,
  entryViewOf,
  entryViewsOf,
  importAnswers,
  kindOf,
  parseAnswersFile,
  type Question,
  type Survey,
} from '../../src/shared';
import { sheetOf, surveyOf } from './builders';

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

/** 質問を、1 つだけ持つ定義と、その回答の 1 件（`buildAnswersDoc` が作る） */
function viewOfAnswer(raw: Record<string, unknown>, answer: Record<string, unknown> | undefined) {
  const survey = surveyOf({ id: 'v', title: 'ビュー', questions: [{ id: 'x', title: '質問', ...raw }] });
  const question = survey.questions[0] as Question;
  const entry = buildAnswersDoc(survey, sheetOf(answer ? { x: answer } : {}), { now: 'x' }).answers[0] as AnswerEntry;
  return { view: answerViewOf(question, entry), entry };
}

describe('fixtures の 13 問（answers.v1.json）', () => {
  const rawSurvey = JSON.parse(fixture('survey.v1.json'));
  const survey: Survey = surveyOf(rawSurvey);
  const parsed = parseAnswersFile(fixture('answers.v1.json'));
  if (!parsed.ok) throw new Error('回答ファイルを読めません');
  const doc = parsed.value;
  const views = new Map<string, AnswerView | null>(
    doc.answers.map((e) => {
      const q = survey.questions.find((x) => x.id === e.id) as Question;
      return [e.id, answerViewOf(q, e)];
    }),
  );

  test('single：選んだ選択肢。「その他」は、書いた内容つき', () => {
    expect(views.get('freq')).toEqual({
      kind: 'chips',
      items: [{ label: 'その他', other: true }],
      multiple: false,
      other: 'たまに',
    });
  });
  test('multi：選んだ順にラベル。「その他」の内容は、1 つ', () => {
    expect(views.get('feat')).toEqual({
      kind: 'chips',
      items: [
        { label: 'A', other: false },
        { label: 'その他', other: true },
      ],
      multiple: true,
      other: '独自の機能',
    });
  });
  test('yesno・scale・number（わからない）・date', () => {
    expect(views.get('ok')).toEqual({ kind: 'bool', value: true, label: 'はい！', tone: 'positive' });
    expect(views.get('sat')).toEqual({
      kind: 'meter',
      min: 1,
      max: 5,
      value: 5,
      position: 1,
      valueLabel: '満足',
      minLabel: '不満',
      maxLabel: '満足',
    });
    expect(views.get('age')).toBeNull(); // 「答えたくない」：見せる値がない
    expect(views.get('when')).toEqual({ kind: 'scalar', text: '2025年4月1日（火）', unit: undefined });
  });
  test('text：書かれた文字そのまま（Markdown のフェンスも、文字）', () => {
    expect(views.get('memo')).toEqual({ kind: 'quote', text: '1 行目\n```js\nx\n```' });
  });
  test('rank・matrix・allocate・list', () => {
    expect(views.get('rk')).toEqual({ kind: 'ranking', ranked: ['見た目', '速さ'], rest: ['安さ'] });
    expect(views.get('mx')).toEqual({
      kind: 'table',
      columns: ['悪い', '良い'],
      rows: [
        { label: '速さ', cells: ['良い'] },
        { label: '見た目', cells: ['悪い'] },
      ],
      multiple: false,
    });
    expect(views.get('al')).toEqual({
      kind: 'shares',
      unit: '%',
      total: 100,
      sum: 100,
      items: [
        { label: '開発', swatch: 0, value: 70, ratio: 0.7 },
        { label: '運用', swatch: 1, value: 30, ratio: 0.3 },
      ],
    });
    expect(views.get('ls')).toEqual({ kind: 'list', items: ['遅い', '高い'] });
  });
  test('compare：選んだ案・案ごとの意見・ピンの本文と位置。未回答でも、意見とピンは見せる', () => {
    const ui = views.get('ui');
    expect(ui).toMatchObject({ kind: 'compare', chosen: ['案 A'] });
    expect(ui?.kind === 'compare' && ui.opinions.length + ui.pins.length).toBeGreaterThan(0);
    const ui2 = views.get('ui2');
    if (ui2 === undefined || ui2 === null) return;
    expect(ui2).toMatchObject({ kind: 'compare', chosen: [] });
  });
  test('取り込んだ回答（importAnswers）から作った回答も、同じ見え方', () => {
    const imported = importAnswers(survey, doc).sheet;
    const again = buildAnswersDoc(survey, imported, { now: 'x' }).answers;
    expect(again.map((e) => answerViewOf(survey.questions.find((q) => q.id === e.id) as Question, e))).toEqual(
      doc.answers.map((e) => views.get(e.id)),
    );
  });
});

describe('境界', () => {
  test('未回答・わからない・答えたくない・条件で非表示は、見せる中身がない（null）。compare だけ、意見・ピンがあれば見せる', () => {
    expect(viewOfAnswer({ type: 'single', options: ['A', 'B'] }, undefined).view).toBeNull();
    expect(viewOfAnswer({ type: 'single', options: ['A', 'B'] }, { pass: 'unknown' }).view).toBeNull();
    expect(viewOfAnswer({ type: 'text' }, { pass: 'declined', value: '残った値' }).view).toBeNull();
    const compare = {
      type: 'compare',
      options: [
        { id: 'a', label: '案 A', preview: 'x' },
        { id: 'b', label: '案 B', preview: 'y' },
      ],
    };
    expect(viewOfAnswer(compare, undefined).view).toBeNull();
    expect(viewOfAnswer(compare, { pass: 'unknown', notes: { a: '良い' } }).view).toEqual({
      kind: 'compare',
      chosen: [],
      opinions: [{ option: '案 A', text: '良い' }],
      pins: [],
    });
  });

  test('info は、いつも null（登録簿に、view がある）', () => {
    const survey = surveyOf({
      id: 'v',
      title: 'ビュー',
      questions: [
        { id: 'i', type: 'info', title: '説明', description: 'x' },
        { id: 'y', type: 'text', title: '質問' },
      ],
    });
    const q = survey.questions[0] as Question;
    expect(kindOf(q).view(q, { id: 'i', type: 'info', question: '', status: 'answered' })).toBeNull();
  });

  test('multi：0 件・選択肢にない id は、見せない（ラベルに解決できたものだけ）', () => {
    const multi = { type: 'multi', options: ['A', 'B', 'C'] };
    expect(viewOfAnswer(multi, { value: [] }).view).toBeNull();
    const only = viewOfAnswer(multi, { value: ['o2', 'zzz'] }).view;
    expect(only).toMatchObject({ kind: 'chips', multiple: true, items: [{ label: 'B', other: false }] });
    // 回答ファイル（外から来た値）に、存在しない id が残っていても、ラベルを作れないものは見せない
    const survey = surveyOf({ id: 'v', title: 'v', questions: [{ id: 'x', ...multi, title: 'q' }] });
    const q = survey.questions[0] as Question;
    const entry: AnswerEntry = { id: 'x', type: 'multi', question: 'q', status: 'answered', value: ['o3', 'gone'] };
    expect(answerViewOf(q, entry)).toMatchObject({ items: [{ label: 'C' }] });
    expect(answerViewOf(q, { ...entry, value: ['gone'] })).toBeNull();
  });

  test('single：「その他」を選んだが、内容が空（途中）：チップだけ。内容は undefined', () => {
    const { view, entry } = viewOfAnswer(
      { type: 'single', options: ['A', { id: 'o', label: 'その他', other: true }] },
      { value: 'o' },
    );
    expect(entry.status).toBe('partial');
    expect(view).toMatchObject({ items: [{ label: 'その他', other: true }], other: undefined });
  });

  test('rank：一部だけ順位をつけた（途中）：順位のある項目と、順位なしの項目。重複・知らない id は数えない', () => {
    const { view, entry } = viewOfAnswer(
      { type: 'rank', top: 3, options: ['A', 'B', 'C', 'D'] },
      { value: ['o3', 'o3', 'zzz', 'o1'] },
    );
    expect(entry.status).toBe('partial');
    expect(view).toEqual({ kind: 'ranking', ranked: ['C', 'A'], rest: ['B', 'D'] });
  });

  test('allocate：合計が 100 でない（途中）：合計と、棒の長さ。超えたときは、超えたぶんで割る。0 の項目も、並べる', () => {
    const partial = viewOfAnswer({ type: 'allocate', options: ['A', 'B', 'C'] }, { value: { o1: 30, o2: 20 } }).view;
    expect(partial).toEqual({
      kind: 'shares',
      unit: '%',
      total: 100,
      sum: 50,
      items: [
        { label: 'A', swatch: 0, value: 30, ratio: 0.3 },
        { label: 'B', swatch: 1, value: 20, ratio: 0.2 },
        { label: 'C', swatch: 2, value: 0, ratio: 0 },
      ],
    });
    const over = viewOfAnswer({ type: 'allocate', options: ['A', 'B'] }, { value: { o1: 150, o2: 50 } }).view;
    expect(over).toMatchObject({ sum: 200, items: [{ ratio: 0.75 }, { ratio: 0.25 }] });
    expect(viewOfAnswer({ type: 'allocate', options: ['A', 'B'] }, { value: { o1: 0 } }).view).toBeNull();
  });

  test('matrix：答えていない行は、空の cells。複数選択の行は、選んだ列すべて', () => {
    const { view } = viewOfAnswer(
      { type: 'matrix', multiple: true, rows: ['R1', 'R2'], columns: ['C1', 'C2', 'C3'] },
      { value: { o1: ['o1', 'o3'] } },
    );
    expect(view).toEqual({
      kind: 'table',
      columns: ['C1', 'C2', 'C3'],
      rows: [
        { label: 'R1', cells: ['C1', 'C3'] },
        { label: 'R2', cells: [] },
      ],
      multiple: true,
    });
  });

  test('scale：段階ごとのラベルがあれば、選んだ段階の呼び名と両端。なければ、両端のときだけ', () => {
    const labeled = viewOfAnswer({ type: 'scale', min: 1, max: 3, labels: ['低', '中', '高'] }, { value: 2 }).view;
    expect(labeled).toMatchObject({ position: 0.5, valueLabel: '中', minLabel: '低', maxLabel: '高' });
    const ends = { type: 'scale', minLabel: '不満', maxLabel: '満足' };
    expect(viewOfAnswer(ends, { value: 3 }).view).toMatchObject({ valueLabel: undefined, minLabel: '不満' });
    expect(viewOfAnswer(ends, { value: 1 }).view).toMatchObject({ valueLabel: '不満' });
    expect(viewOfAnswer(ends, { value: 9 }).view).toBeNull(); // 範囲外は、回答として数えない
  });

  test('number（単位つき・範囲外＝途中でも、値は見せる）・date（実在しない日付は、入力のまま）', () => {
    expect(viewOfAnswer({ type: 'number', unit: '歳' }, { value: 42 }).view).toEqual({
      kind: 'scalar',
      text: '42',
      unit: '歳',
    });
    expect(viewOfAnswer({ type: 'number', max: 10 }, { value: 99 }).view).toEqual({
      kind: 'scalar',
      text: '99',
      unit: undefined,
    });
    expect(viewOfAnswer({ type: 'date' }, { value: '2025-02-30' }).view).toEqual({
      kind: 'scalar',
      text: '2025-02-30',
      unit: undefined,
    });
    expect(viewOfAnswer({ type: 'date' }, { value: '2024-02-29' }).view).toMatchObject({ text: '2024年2月29日（木）' });
  });

  test('text：形の誤り（メール）でも、書いた文字は見せる。`<script>` は、文字のまま（モデルは、HTML にしない）', () => {
    const { view, entry } = viewOfAnswer({ type: 'text', inputType: 'email' }, { value: '<script>alert(1)</script>' });
    expect(entry.status).toBe('partial');
    expect(view).toEqual({ kind: 'quote', text: '<script>alert(1)</script>' });
  });

  test('list：空の項目は落ちる。0 件は null', () => {
    expect(viewOfAnswer({ type: 'list' }, { value: ['  ', ''] }).view).toBeNull();
    expect(viewOfAnswer({ type: 'list' }, { value: [' 遅い ', '', '高い'] }).view).toEqual({
      kind: 'list',
      items: ['遅い', '高い'],
    });
  });

  test('compare：意見は案の順・ピンは本文と位置（where は、案の名前つき）', () => {
    const raw = {
      type: 'compare',
      options: [
        { id: 'a', label: '案 A', preview: [{ type: 'code', code: 'x' }] },
        { id: 'b', label: '案 B', preview: '説明' },
      ],
    };
    const { view } = viewOfAnswer(raw, {
      value: 'b',
      notes: { b: '二つ目', a: '一つ目' },
      pins: [{ opt: 'a', block: 0, x: 10, y: 20, text: 'ここ' }],
    });
    expect(view).toMatchObject({
      kind: 'compare',
      chosen: ['案 B'],
      opinions: [
        { option: '案 A', text: '一つ目' },
        { option: '案 B', text: '二つ目' },
      ],
      pins: [{ where: '案 A・コード', text: 'ここ', x: 10, y: 20 }],
    });
  });
});

describe('回答 1 件の全体（entryViewOf・entryViewsOf）：確認画面と管理画面が、同じ決めで描く', () => {
  const entry = (raw: Record<string, unknown>, answer: Record<string, unknown> | undefined) => {
    const survey = surveyOf({ id: 'v', title: 'v', questions: [{ id: 'x', title: '質問', ...raw }] });
    const q = survey.questions[0] as Question;
    const e = buildAnswersDoc(survey, sheetOf(answer ? { x: answer } : {}), { now: 'x' }).answers[0] as AnswerEntry;
    return entryViewOf(q, e);
  };

  test('状態：回答済み（ok）・わからない／答えたくない／未回答（muted）。補足は、どの状態でも持つ', () => {
    const single = { type: 'single', options: ['A', 'B'] };
    expect(entry(single, { value: 'o1', comment: '補足' })).toMatchObject({
      status: 'answered',
      statusLabel: '回答済み',
      tone: 'ok',
      comment: '補足',
      problem: undefined,
      body: { kind: 'chips' },
    });
    expect(entry(single, { pass: 'unknown', comment: '迷う' })).toMatchObject({
      status: 'unknown',
      tone: 'muted',
      body: null,
      comment: '迷う',
    });
    expect(entry(single, undefined)).toMatchObject({
      status: 'unanswered',
      statusLabel: '未回答',
      tone: 'muted',
      body: null,
    });
  });

  test('途中：入っている分を見せ、残りの理由を添える（warn）。入力の形の誤りは、その理由（danger）', () => {
    expect(entry({ type: 'rank', top: 3, options: ['A', 'B', 'C', 'D'] }, { value: ['o2'] })).toMatchObject({
      status: 'partial',
      tone: 'warn',
      problem: 'あと 2 個、順位をつけてください（上位 3 個）',
      body: { kind: 'ranking', ranked: ['B'] },
    });
    expect(entry({ type: 'allocate', options: ['A', 'B'] }, { value: { o1: 30 } })).toMatchObject({
      problem: '合計を 100%にしてください（いま 30%）',
    });
    expect(entry({ type: 'text', inputType: 'email' }, { value: 'x' })).toMatchObject({
      status: 'partial',
      statusLabel: '入力の誤り',
      tone: 'danger',
      problem: 'メールアドレスの形式（例：name@example.com）で入力してください',
      body: { kind: 'quote', text: 'x' },
    });
  });

  test('サーバーが返す回答ファイルの中身（AnswersDoc）から、質問ごとに作る：定義にない質問は、含めない', () => {
    const survey = surveyOf({ id: 'v', title: 'v', questions: [{ id: 'x', type: 'text', title: '質問' }] });
    const doc = buildAnswersDoc(survey, sheetOf({ x: { value: 'こんにちは' } }), { now: 'x' });
    const withStray = {
      ...doc,
      answers: [...doc.answers, { id: 'gone', type: 'text', question: '?', status: 'answered' as const, text: 'x' }],
    };
    expect(entryViewsOf(survey, withStray).map((v) => v.id)).toEqual(['x']);
  });
});

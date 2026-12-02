import { describe, expect, test } from 'vitest';
import {
  computeVisible,
  emptySheet,
  estimateMinutes,
  hashSurvey,
  inspectSurvey,
  pagesOf,
  parseSurvey,
  questionIndex,
  questionNumbers,
  stripForCustomer,
  usesMermaid,
} from '../../src/shared';
import { baseSurvey, compareSurvey, errorsOf, sheetOf, surveyOf, warningsOf } from './builders';

describe('定義の検査（parseSurvey）', () => {
  test('文字列の選択肢に id が振られ、定義のエラーは path つきで返る', () => {
    const survey = surveyOf(baseSurvey());
    const first = survey.questions[0];
    expect(first?.type === 'single' && first.options.map((o) => o.id)).toEqual(['o1', 'o2', 'x']);

    const bad = baseSurvey();
    bad.id = 'Bad ID';
    bad.sections[0].questions[1].type = 'nope';
    bad.sections[0].questions.push({ id: 'freq', type: 'text', title: 'dup' });
    const r = parseSurvey(bad);
    expect(r.ok).toBe(false);
    const errors = errorsOf(bad);
    expect(errors.some((e) => e.startsWith('id:'))).toBe(true);
    expect(errors.some((e) => e.includes('"nope"'))).toBe(true);
    expect(errors.some((e) => e.includes('重複'))).toBe(true);
  });

  test('オブジェクトでない定義・質問のない定義は、エラー', () => {
    expect(errorsOf('x')).toEqual(['定義が JSON のオブジェクトではありません']);
    expect(errorsOf({ id: 'a', title: 't' })).toContain(
      'sections: 質問がありません（sections か questions が必要です）',
    );
    expect(errorsOf({ id: 'a', title: 't', questions: [{ id: 'i', type: 'info', title: '説明' }] })).toContain(
      'sections: 答える質問がありません（info だけです）',
    );
  });

  test('showIf が存在しない質問・自分自身を参照するとエラー、後ろの質問は警告', () => {
    const ghost = baseSurvey();
    ghost.sections[0].questions[2].showIf = { q: 'ghost', is: 1 };
    expect(errorsOf(ghost).some((e) => e.includes('"ghost"'))).toBe(true);

    const self = baseSurvey();
    self.sections[0].questions[2].showIf = { q: 'sat', gte: 3 };
    expect(errorsOf(self).some((e) => e.includes('自分自身'))).toBe(true);

    const later = baseSurvey();
    later.sections[0].questions[0].showIf = { q: 'sat', gte: 3 };
    expect(errorsOf(later)).toEqual([]);
    expect(warningsOf(later).some((w) => w.includes('後ろ'))).toBe(true);
  });

  test('条件：演算子はちょうど 1 つ・値の型が合わないものはエラー', () => {
    const withCond = (showIf: unknown) => {
      const raw = baseSurvey();
      raw.sections[0].questions[2].showIf = showIf;
      return errorsOf(raw);
    };
    expect(withCond({ q: 'freq' }).some((e) => e.includes('ちょうど 1 つ'))).toBe(true);
    expect(withCond({ q: 'freq', is: 'o1', isNot: 'o2' }).some((e) => e.includes('ちょうど 1 つ'))).toBe(true);
    expect(withCond({ q: 'freq', in: 'o1' }).some((e) => e.includes('.in: 配列が必要です'))).toBe(true);
    expect(withCond({ q: 'freq', gt: '3' }).some((e) => e.includes('.gt: 数値が必要です'))).toBe(true);
    expect(withCond({ any: { q: 'freq', is: 'o1' } }).some((e) => e.includes('.any: 配列が必要です'))).toBe(true);
    expect(withCond('x').some((e) => e.includes('条件はオブジェクトです'))).toBe(true);
    expect(
      withCond([
        { q: 'freq', is: 'o1' },
        { q: 'freq', isNot: 'o2' },
      ]),
    ).toEqual([]);
  });

  test('警告：質問が多い・必須が多い・所要時間が長い', () => {
    const many = {
      id: 'many',
      title: 'たくさん',
      questions: Array.from({ length: 41 }, (_, i) => ({ id: `q${i}`, type: 'yesno', title: `質問 ${i}` })),
    };
    expect(warningsOf(many).some((w) => w.includes('41 問'))).toBe(true);
    const strict = {
      id: 'strict',
      title: '必須だらけ',
      questions: Array.from({ length: 5 }, (_, i) => ({
        id: `q${i}`,
        type: 'yesno',
        title: `質問 ${i}`,
        required: true,
      })),
    };
    expect(warningsOf(strict).some((w) => w.includes('必須の質問が多すぎます'))).toBe(true);
    const long = {
      id: 'long',
      title: '長い',
      questions: Array.from({ length: 6 }, (_, i) => ({ id: `q${i}`, type: 'list', title: `質問 ${i}` })),
    };
    expect(warningsOf(long).some((w) => w.includes('所要時間'))).toBe(false);
    const longer = {
      id: 'long',
      title: '長い',
      questions: Array.from({ length: 25 }, (_, i) => ({ id: `q${i}`, type: 'list', title: `質問 ${i}` })),
    };
    expect(warningsOf(longer).some((w) => w.includes('所要時間'))).toBe(true);
    expect(warningsOf({ ...longer, estimateMinutes: 30 }).some((w) => w.includes('所要時間'))).toBe(false);
  });

  test('失敗でも、警告は返る（check が両方を見せる）', () => {
    const raw = baseSurvey();
    raw.id = 'Bad ID';
    raw.sections[0].questions[0].showIf = { q: 'sat', gte: 3 };
    const r = inspectSurvey(raw);
    expect(r.result.ok).toBe(false);
    expect(r.warnings.some((w) => w.message.includes('後ろ'))).toBe(true);
  });

  test('各種類の検査（範囲・選択肢の数・参照）', () => {
    const one = (q: Record<string, unknown>) =>
      errorsOf({ id: 'k', title: 't', questions: [{ id: 'q', title: '質問', ...q }] });
    expect(one({ type: 'single', options: ['a'] })).toEqual([
      'sections[0].questions[0](q).options: 2〜30 個にしてください（いま 1 個）',
    ]);
    expect(one({ type: 'scale', min: 3, max: 3 })[0]).toContain('max は min より大きく');
    expect(one({ type: 'scale', labels: ['a', 'b'] })[0]).toContain('段階の数（5）と同じ長さ');
    expect(one({ type: 'allocate', options: ['a', 'b'], total: 100, step: 30 })[0]).toContain('割り切れる');
    expect(one({ type: 'rank', options: ['a', 'b'], top: 3 })[0]).toContain('.top');
    expect(one({ type: 'multi', options: ['a', 'b'], min: 3, max: 1 })).toContain(
      'sections[0].questions[0](q): min が max より大きいです',
    );
    expect(one({ type: 'single', options: ['a', 'b'], style: 'dropdown', recommended: 'zzz' })).toEqual([
      'sections[0].questions[0](q).recommended: "zzz" は選択肢にありません',
    ]);
    expect(one({ type: 'multi', options: ['a', 'b'], style: 'dropdown' })[0]).toContain(
      'multi では dropdown は使えません',
    );
    expect(one({ type: 'text', recommended: 'a' })[0]).toContain('single / multi / compare だけで使えます');
    expect(one({ type: 'single', options: ['a', 'b'], allowOther: true, otherLabel: '他' })).toEqual([]);
    expect(one({ type: 'single', options: ['a', { id: 'other', label: 'x' }], allowOther: true })[0]).toContain(
      'allowOther',
    );
    expect(one({ type: 'single', options: [{ id: 'a' }, 'b'] })[0]).toContain('label');
    expect(one({ type: 'single', options: [{ id: 'a b', label: 'x' }, 'b'] })[0]).toContain('使えません');
    expect(one({ type: 'weird' })[0]).toContain('"weird" は未対応です');
    expect(one({ type: 'text', title: ' ' })[0]).toContain('質問文が必要です');
  });

  test('既定値：補足・パス・必須・info', () => {
    const survey = surveyOf({
      id: 'defaults',
      title: 't',
      questions: [
        { id: 'a', type: 'single', title: 'a', options: ['x', 'y'] },
        { id: 'b', type: 'text', title: 'b', required: true },
        { id: 'c', type: 'info', title: 'c', required: true, tone: 'warn' },
      ],
    });
    const [a, b, c] = survey.questions;
    expect([a?.comment, a?.allowPass, a?.required]).toEqual([true, true, false]);
    expect([b?.comment, b?.allowPass, b?.required]).toEqual([false, false, true]);
    expect([c?.required, c?.allowPass, c?.type === 'info' && c.tone]).toEqual([false, false, 'warn']);
    expect(survey.layout).toBe('question');
    expect(survey.round).toBe(1);
    expect(survey.version).toBe('1');
  });

  test('節の round・intent は、型に載る', () => {
    const survey = surveyOf({
      id: 'r',
      title: 't',
      sections: [
        {
          id: 's',
          title: '節',
          round: 2,
          questions: [{ id: 'q', type: 'text', title: 'q', intent: '理由を知りたい' }],
        },
      ],
    });
    expect(survey.sections[0]?.round).toBe(2);
    expect(survey.questions[0]?.intent).toBe('理由を知りたい');
    expect(survey.questions[0]?.sectionId).toBe('s');
  });
});

describe('条件と表示', () => {
  const conditionSurvey = (showIf: unknown) =>
    surveyOf({
      id: 'cond',
      title: '条件',
      questions: [
        {
          id: 'q1',
          type: 'matrix',
          title: '行列',
          rows: ['r1', 'r2'].map((l, i) => ({ id: `r${i + 1}`, label: l })),
          columns: [
            { id: 'c1', label: 'c1' },
            { id: 'c2', label: 'c2' },
          ],
        },
        { id: 'q2', type: 'number', title: '数' },
        { id: 'q3', type: 'text', title: '対象', showIf },
      ],
    });
  const shown = (showIf: unknown, answers: Parameters<typeof sheetOf>[0]) =>
    computeVisible(conditionSurvey(showIf), sheetOf(answers)).q3;
  const a = { q1: { value: { r1: 'c1' } }, q2: { value: 4 } };

  test('all / any / not / answered / 行指定 / 比較', () => {
    expect(shown({ q: 'q1', row: 'r1', is: 'c1' }, a)).toBe(true);
    expect(shown({ q: 'q1', row: 'r2', is: 'c1' }, a)).toBe(false);
    expect(shown({ all: [{ q: 'q2', gte: 4 }, { not: { q: 'q2', gt: 4 } }] }, a)).toBe(true);
    expect(
      shown(
        {
          any: [
            { q: 'q2', lt: 2 },
            { q: 'q1', row: 'r2', answered: true },
          ],
        },
        a,
      ),
    ).toBe(false);
    expect(shown({ q: 'q1', row: 'r2', answered: false }, a)).toBe(true);
    expect(shown({ q: 'q2', in: [3, 4] }, a)).toBe(true);
    expect(shown({ q: 'q2', isNot: 4 }, a)).toBe(false);
    expect(
      shown(
        [
          { q: 'q2', lte: 4 },
          { q: 'q2', gt: 3 },
        ],
        a,
      ),
    ).toBe(true);
    expect(shown({ q: 'q2', gt: 1 }, {})).toBe(false);
  });

  test('pass した質問の値は、条件に効かない', () => {
    expect(shown({ q: 'q2', gte: 4 }, { q2: { value: 4, pass: 'declined' } })).toBe(false);
  });

  test('隠れた質問の回答は、あとの条件に効かない', () => {
    const raw = baseSurvey();
    raw.sections[0].questions.push({ id: 'why', type: 'text', title: '理由', showIf: { q: 'feat', includes: 'o2' } });
    const survey = surveyOf(raw);

    let vis = computeVisible(survey, sheetOf({ freq: { value: 'o1' }, feat: { value: ['o2'] } }));
    expect(vis.feat).toBe(true);
    expect(vis.why).toBe(true);

    vis = computeVisible(survey, sheetOf({ freq: { value: 'o2' }, feat: { value: ['o2'] } }));
    expect(vis.feat).toBe(false);
    expect(vis.why).toBe(false);
  });

  test('節の showIf は、節の質問すべてに効く', () => {
    const survey = surveyOf({
      id: 'sec',
      title: '節',
      sections: [
        { id: 'a', questions: [{ id: 'gate', type: 'yesno', title: '続けますか' }] },
        {
          id: 'b',
          showIf: { q: 'gate', is: 'yes' },
          questions: [
            { id: 'x', type: 'text', title: 'x' },
            { id: 'y', type: 'text', title: 'y' },
          ],
        },
      ],
    });
    expect(computeVisible(survey, emptySheet())).toEqual({ gate: true, x: false, y: false });
    expect(computeVisible(survey, sheetOf({ gate: { value: 'yes' } }))).toEqual({ gate: true, x: true, y: true });
  });
});

describe('ページ・番号・見積もり', () => {
  const layoutSurvey = (layout: string) =>
    surveyOf({
      id: 'pages',
      title: 'ページ',
      layout,
      sections: [
        {
          id: 'a',
          title: 'A',
          questions: [
            { id: 'intro', type: 'info', title: '説明' },
            { id: 'q1', type: 'text', title: '1' },
            { id: 'q2', type: 'text', title: '2', showIf: { q: 'q1', answered: true } },
          ],
        },
        {
          id: 'b',
          title: 'B',
          questions: [
            { id: 'q3', type: 'text', title: '3' },
            { id: 'outro', type: 'info', title: '終わり' },
          ],
        },
      ],
    });

  test('question：info は次の質問のページに添え、最後の info は単独のページ', () => {
    const s = layoutSurvey('question');
    const pages = pagesOf(s, computeVisible(s, emptySheet()));
    expect(pages.map((p) => p.questionIds)).toEqual([['intro', 'q1'], ['q3'], ['outro']]);
    expect(pages.map((p) => p.sectionId)).toEqual(['a', 'b', 'b']);
    expect(pages[0]?.key).toBe('intro,q1');
  });

  test('section / all：節ごと・全部で 1 ページ（隠れた質問も含む）。表示中がなければ作らない', () => {
    const sec = layoutSurvey('section');
    const vis = computeVisible(sec, emptySheet());
    expect(pagesOf(sec, vis).map((p) => p.questionIds)).toEqual([
      ['intro', 'q1', 'q2'],
      ['q3', 'outro'],
    ]);
    expect(pagesOf(layoutSurvey('all'), vis).map((p) => p.questionIds)).toEqual([['intro', 'q1', 'q2', 'q3', 'outro']]);
    expect(
      pagesOf(sec, { intro: false, q1: false, q2: false, q3: true, outro: false }).map((p) => p.sectionId),
    ).toEqual(['b']);
  });

  test('通し番号は表示中の質問だけ（info は数えない）。引き当てもできる', () => {
    const s = layoutSurvey('question');
    expect(questionNumbers(s, computeVisible(s, emptySheet()))).toEqual({ q1: 1, q3: 2 });
    expect(questionNumbers(s, computeVisible(s, sheetOf({ q1: { value: 'x' } })))).toEqual({ q1: 1, q2: 2, q3: 3 });
    expect(questionIndex(s).get('q3')?.type).toBe('text');
    expect(questionIndex(s).get('nope')).toBeUndefined();
    expect(questionIndex(s)).toBe(questionIndex(s));
  });

  test('所要時間：既定は質問から見積もり、estimateMinutes があればそれ', () => {
    const s = surveyOf({
      id: 'est',
      title: '見積',
      questions: [
        { id: 'a', type: 'text', title: 'a', multiline: true },
        { id: 'b', type: 'matrix', title: 'b', rows: ['1', '2', '3', '4'], columns: ['x', 'y'] },
      ],
    });
    expect(estimateMinutes(s)).toBe(Math.ceil((120 + 60) / 60));
    expect(
      estimateMinutes(
        surveyOf({ id: 'e2', title: 't', estimateMinutes: 7, questions: [{ id: 'a', type: 'text', title: 'a' }] }),
      ),
    ).toBe(7);
    expect(
      estimateMinutes(surveyOf({ id: 'e3', title: 't', questions: [{ id: 'a', type: 'yesno', title: 'a' }] })),
    ).toBe(1);
  });
});

describe('ハッシュと顧客向けの投影', () => {
  test('intent などの AI 専用キーと順序に影響されない。顧客に見える内容が変わると変わる', () => {
    const a = baseSurvey();
    const b = baseSurvey();
    b.purpose = '内部メモ';
    b.sections[0].questions[0].intent = '解約の理由を知りたい';
    b.sections[0].questions[0]._memo = 'x';
    expect(hashSurvey(a)).toBe(hashSurvey(b));
    const stripped = JSON.parse(JSON.stringify(stripForCustomer(b)));
    expect('intent' in (stripped.sections[0]?.questions[0] ?? {})).toBe(false);
    expect('_memo' in (stripped.sections[0]?.questions[0] ?? {})).toBe(false);
    expect('purpose' in stripped).toBe(false);

    const reordered = JSON.parse(JSON.stringify(a));
    reordered.sections[0].questions[0] = Object.fromEntries(
      Object.entries(reordered.sections[0].questions[0]).reverse(),
    );
    expect(hashSurvey(a)).toBe(hashSurvey(reordered));

    const c = baseSurvey();
    c.sections[0].questions[0].title = '別の質問';
    expect(hashSurvey(a)).not.toBe(hashSurvey(c));
  });

  test('mermaid の使用検出：コードブロックと type:mermaid のブロックだけ', () => {
    expect(usesMermaid({ a: [{ description: '説明\n\n```mermaid\nflowchart LR\n A-->B\n```' }] })).toBe(true);
    expect(usesMermaid({ description: 'mermaid という言葉だけ' })).toBe(false);
    expect(usesMermaid(compareSurvey())).toBe(true);
    const plain = compareSurvey();
    plain.questions[0].options[0].preview.pop();
    expect(usesMermaid(plain)).toBe(false);
  });
});

describe('compare の定義', () => {
  test('文字列の preview は markdown ブロックになり、pick の既定は one', () => {
    const s = surveyOf(compareSurvey());
    const q = s.questions[0];
    expect(q?.type === 'compare' && q.options[1]?.preview).toEqual([{ type: 'markdown', content: '説明だけの案' }]);
    expect(q?.type === 'compare' && [q.pick, q.columns, q.allowMore, q.recommended]).toEqual([
      'one',
      null,
      true,
      ['a'],
    ]);
  });

  test('検査：preview 必須・ブロックの種類・案の数・recommended・pick・columns', () => {
    const bad = compareSurvey();
    const opts = bad.questions[0].options;
    opts[1].preview = undefined;
    opts[0].preview.push({ type: 'video', src: 'x' }, { type: 'html' });
    Object.assign(bad.questions[0] ?? {}, { pick: 'many', columns: 9, recommended: 'zzz' });
    const errors = errorsOf(bad);
    for (const needle of ['options[1].preview', 'video', '.content', '.pick', '.columns', '"zzz"']) {
      expect(
        errors.some((e) => e.includes(needle)),
        needle,
      ).toBe(true);
    }

    const many = compareSurvey();
    many.questions[0].options = Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, label: `x${i}`, preview: 'p' }));
    expect(errorsOf(many).some((e) => e.includes('2〜8'))).toBe(true);

    const nine = compareSurvey();
    nine.questions[0].options[0].preview = Array.from({ length: 9 }, () => ({ type: 'markdown', content: 'm' }));
    expect(errorsOf(nine).some((e) => e.includes('8 個まで'))).toBe(true);
  });

  test('id が使えない案でも、その案の preview の誤りを報告する', () => {
    const raw = compareSurvey();
    Object.assign(raw.questions[0]?.options[0] ?? {}, { id: 'a,b', preview: [{ type: 'video' }] });
    const errors = errorsOf(raw);
    expect(errors.some((e) => e.includes('options[0].id'))).toBe(true);
    expect(errors.some((e) => e.includes('options[0].preview[0].type'))).toBe(true);
  });
});

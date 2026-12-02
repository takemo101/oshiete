// AI モードのテストが共有する、定義の例（intent・purpose は AI 専用）と、回答の例。
type Json = Record<string, unknown>;

/** テストが、質問を書き換えられる形の定義 */
export interface MutableSurvey extends Json {
  sections: ({ questions: Json[] } & Json)[];
}

/** 定義の質問（節の番号・質問の番号）。なければ、投げる */
export function questionAt(survey: MutableSurvey, section: number, index: number): Json {
  const q = survey.sections[section]?.questions[index];
  if (q === undefined) throw new Error(`sections[${section}].questions[${index}] がありません`);
  return q;
}

export function sectionAt(survey: MutableSurvey, section: number): { questions: Json[] } & Json {
  const s = survey.sections[section];
  if (s === undefined) throw new Error(`sections[${section}] がありません`);
  return s;
}

/** いろいろな型の質問を持つ定義 */
export function demoSurvey(extra: Json = {}): MutableSurvey {
  return {
    id: 'demo-survey',
    title: '業務ヒアリング',
    description: '最初の説明です。',
    purpose: 'SECRET-PURPOSE',
    sections: [
      {
        title: '現状',
        questions: [
          {
            id: 'tool',
            type: 'single',
            title: '何で管理していますか？',
            required: true,
            allowOther: true,
            intent: 'SECRET-INTENT-TOOL',
            options: [
              { id: 'excel', label: 'Excel' },
              { id: 'paper', label: '紙' },
            ],
          },
          {
            id: 'pain',
            type: 'multi',
            title: '困りごと',
            intent: 'SECRET-INTENT-PAIN',
            options: [
              { id: 'double', label: '二重入力' },
              { id: 'lost', label: '探すのが大変' },
              { id: 'miss', label: 'ミスが多い' },
            ],
          },
          { id: 'load', type: 'scale', title: '負担', min: 1, max: 5, intent: 'SECRET-INTENT-LOAD' },
          { id: 'memo', type: 'text', title: '自由記述', multiline: true },
        ],
      },
      {
        title: '詳細',
        questions: [
          { id: 'rk', type: 'rank', title: '大事な順', options: ['速さ', '安さ', '使いやすさ'] },
          {
            id: 'mx',
            type: 'matrix',
            title: '満足度',
            rows: [
              { id: 'r1', label: '入力' },
              { id: 'r2', label: '検索' },
            ],
            columns: [
              { id: 'c1', label: '良い' },
              { id: 'c2', label: '悪い' },
            ],
          },
          { id: 'al', type: 'allocate', title: '予算の配分', total: 100, step: 10, options: ['A', 'B'] },
          { id: 'num', type: 'number', title: '人数', unit: '人' },
        ],
      },
    ],
    ...extra,
  };
}

/** compare の案 1 つ（preview つき） */
export const designOption = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  label: `案 ${id.toUpperCase()}`,
  description: `**${id}** の説明`,
  preview: [
    { type: 'markdown', content: `${id} の文章` },
    { type: 'code', code: `const ${id} = 1;`, lang: 'ts' },
  ],
  ...extra,
});

/** compare（デザイン比較）の質問を 1 つだけ持つ定義 */
export function compareSurvey(extra: Json = {}): MutableSurvey {
  return {
    id: 'design-deck',
    title: 'デザイン比較',
    sections: [
      {
        title: '案',
        questions: [
          {
            id: 'ui',
            type: 'compare',
            title: 'どのデザインが良いですか？',
            intent: 'SECRET-INTENT-UI',
            allowMore: true,
            options: [designOption('a'), designOption('b')],
          },
        ],
      },
    ],
    ...extra,
  };
}

/** 回答の例：Excel・困りごと 2 つ・負担 4・自由記述 */
export const someAnswers = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  tool: { value: 'excel' },
  pain: { value: ['double', 'lost'] },
  load: { value: 4, comment: '繁忙期は特に' },
  memo: { value: '引き継ぎが大変です' },
  ...over,
});

/** 画面が送る本文 */
export const stateBody = (
  answers: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  answers,
  respondent: '田中',
  startedAt: '2025-01-01T00:00:00.000Z',
  finished: false,
  ...extra,
});

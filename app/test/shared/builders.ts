// shared のテスト用の、定義・回答の組み立て（テストの外には出さない）。
import {
  type Answer,
  type AnswerSheet,
  emptySheet,
  formatIssue,
  inspectSurvey,
  parseQuestionId,
  type QuestionId,
  type Survey,
} from '../../src/shared';

/** 書き換えて使う、素の JSON（`JSON.parse` の戻り値なので、型は any。テストの中で、検査の失敗を作るため） */
const json = (v: unknown) => JSON.parse(JSON.stringify(v));

export const baseSurvey = () =>
  json({
    id: 'demo',
    title: 'デモ',
    sections: [
      {
        title: '基本',
        questions: [
          {
            id: 'freq',
            type: 'single',
            title: '頻度',
            required: true,
            options: ['毎日', '週1', { id: 'x', label: 'その他', other: true }],
          },
          {
            id: 'feat',
            type: 'multi',
            title: '機能',
            min: 1,
            options: ['A', 'B', { id: 'none', label: '特になし', exclusive: true }],
            showIf: { q: 'freq', is: 'o1' },
          },
          { id: 'sat', type: 'scale', title: '満足度', minLabel: '不満', maxLabel: '満足' },
        ],
      },
    ],
  });

/** 検査に通る定義（通らなければ、テストを失敗させる） */
export function surveyOf(raw: unknown): Survey {
  const { result } = inspectSurvey(raw);
  if (!result.ok) throw new Error(`定義の検査に失敗: ${result.errors.map(formatIssue).join(' / ')}`);
  return result.value;
}

export const errorsOf = (raw: unknown): string[] => {
  const { result } = inspectSurvey(raw);
  return result.ok ? [] : result.errors.map(formatIssue);
};

export const warningsOf = (raw: unknown): string[] => inspectSurvey(raw).warnings.map(formatIssue);

/** 回答シート（質問 id → 回答）。終了済みにも、できる */
export function sheetOf(answers: Record<string, Answer>, extra: Partial<AnswerSheet> = {}): AnswerSheet {
  return { ...emptySheet(), answers, ...extra };
}

/** 質問 id（`parseQuestionId` を通した値） */
export function qid(s: string): QuestionId {
  const r = parseQuestionId(s);
  if (!r.ok) throw new Error(r.errors.join(''));
  return r.value;
}

export const compareSurvey = () =>
  json({
    id: 'deck',
    title: 'デザイン比較',
    questions: [
      {
        id: 'ui',
        type: 'compare',
        title: 'どのデザインが良いですか？',
        recommended: 'a',
        options: [
          {
            id: 'a',
            label: '案 A',
            preview: [
              { type: 'image', src: 'data:image/png;base64,AAAA', alt: 'A' },
              { type: 'image', src: 'data:image/png;base64,BBBB', alt: 'A2' },
              { type: 'mermaid', content: 'flowchart LR\n A-->B' },
            ],
          },
          { id: 'b', label: '案 B', preview: '説明だけの案' },
        ],
      },
    ],
  });

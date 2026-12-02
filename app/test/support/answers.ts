// 回答ファイル（.md・.json）を、テストで作る。
import {
  type AnswerSheet,
  type AnswersDoc,
  asSurveyJson,
  buildAnswersDoc,
  hashSurvey,
  inspectSurvey,
  toAnswersFile,
} from '../../src/shared';

export interface AnswersOptions {
  readonly respondent?: string;
  readonly finished?: boolean;
  /** 回答ファイルに書くハッシュ（省略: 定義の） */
  readonly hash?: string;
}

/** 定義と、画面の回答（質問 id → 回答）から、回答ファイルの中身（`.md` と `.json`）を作る */
export function answersOf(
  raw: object,
  answers: Record<string, unknown>,
  opts: AnswersOptions = {},
): { md: string; doc: AnswersDoc } {
  const inspected = inspectSurvey(raw);
  if (!inspected.result.ok) throw new Error(JSON.stringify(inspected.result.errors));
  const survey = inspected.result.value;
  // 画面の回答は、検査済みの形（テストが、正しく書く）
  const sheet = {
    answers,
    respondent: opts.respondent ?? '',
    startedAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:10:00.000Z',
    finished: opts.finished ?? true,
  } as unknown as AnswerSheet;
  const json = asSurveyJson(raw);
  if (!json) throw new Error('定義ではありません');
  const doc = buildAnswersDoc(survey, sheet, { hash: opts.hash ?? hashSurvey(json), now: '2025-01-01T00:10:00.000Z' });
  return { md: toAnswersFile(survey, doc), doc };
}

/** 回答の例：Excel・困りごと 2 つ・負担 4・自由記述・順位・表・配分・人数 */
export const fullAnswers = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  tool: { value: 'excel' },
  pain: { value: ['double', 'lost'] },
  load: { value: 4, comment: '繁忙期は特に' },
  memo: { value: '引き継ぎが大変です' },
  rk: { value: ['o2', 'o1', 'o3'] },
  mx: { value: { r1: 'c1', r2: 'c2' } },
  al: { value: { o1: 60, o2: 40 } },
  num: { value: 12 },
  ...over,
});

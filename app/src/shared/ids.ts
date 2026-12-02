// 取り違えると、静かに壊れる値だけを、軽量な branded type にする（docs/design-principles.md の 2）。
// 作るのは、スマートコンストラクタ（parseXxx）だけ。`as QuestionId` は、この中以外では書かない。
import { fail, ok, type Result } from './result';

export type Brand<T, B extends string> = T & { readonly __brand: B };

export type SurveyId = Brand<string, 'SurveyId'>;
export type SectionId = Brand<string, 'SectionId'>;
export type QuestionId = Brand<string, 'QuestionId'>;
export type OptionId = Brand<string, 'OptionId'>;
export type SurveyHash = Brand<string, 'SurveyHash'>;
/** プレビュー上の位置の割合（%）。0〜100・小数 1 桁 */
export type Percent = Brand<number, 'Percent'>;

/** 定義の id（アンケート）の最大文字数 */
export const SURVEY_ID_MAX = 48;
const SURVEY_ID = new RegExp(`^[a-z0-9][a-z0-9-]{0,${SURVEY_ID_MAX - 1}}$`);
const QUESTION_ID = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const OPTION_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/;

export const parseSurveyId = (s: unknown): Result<SurveyId, string> =>
  typeof s === 'string' && SURVEY_ID.test(s)
    ? ok(s as SurveyId)
    : fail('英小文字・数字・ハイフンで、48 字以内（例: customer-interview）');
export const parseQuestionId = (s: unknown): Result<QuestionId, string> =>
  typeof s === 'string' && QUESTION_ID.test(s) ? ok(s as QuestionId) : fail('英字で始まる英数字・_ - の 40 字以内');
export const parseOptionId = (s: unknown): Result<OptionId, string> =>
  typeof s === 'string' && OPTION_ID.test(s) ? ok(s as OptionId) : fail('英数字・_ - . で 40 字以内');
export const asSectionId = (s: string): SectionId => s as SectionId;
export const asSurveyHash = (s: string): SurveyHash => s as SurveyHash;
export const toPercent = (n: number): Percent =>
  (Math.round(Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0)) * 10) / 10) as Percent;

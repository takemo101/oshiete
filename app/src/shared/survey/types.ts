// アンケート（定義）の型。`parseSurvey` を通った値だけが `Survey`（＝検査済み。docs/design-principles.md の 1・2）。
// 日本語の用語は docs/design-principles.md の「用語」。
import type { OptionId, QuestionId, SectionId, SurveyHash, SurveyId } from '../ids';

/** 質問の種類（型と、実行時の一覧が、同じ定義） */
export const QUESTION_TYPES = [
  'single',
  'multi',
  'yesno',
  'scale',
  'text',
  'number',
  'date',
  'rank',
  'matrix',
  'allocate',
  'list',
  'compare',
  'info',
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

/** 回答の条件（showIf）。演算子は、ちょうど 1 つ */
export type ConditionValue = string | number | boolean;
interface QuestionRef {
  readonly q: QuestionId;
  /** matrix の行・allocate の案など、`value` が { id: … } のときの、見る位置 */
  readonly row?: OptionId;
}
export type Condition =
  | { readonly all: readonly Condition[] }
  | { readonly any: readonly Condition[] }
  | { readonly not: Condition }
  | (QuestionRef & { readonly is: ConditionValue })
  | (QuestionRef & { readonly isNot: ConditionValue })
  | (QuestionRef & { readonly in: readonly (string | number)[] })
  | (QuestionRef & { readonly includes: string })
  | (QuestionRef & { readonly gt: number })
  | (QuestionRef & { readonly gte: number })
  | (QuestionRef & { readonly lt: number })
  | (QuestionRef & { readonly lte: number })
  | (QuestionRef & { readonly answered: boolean })
  | readonly Condition[]; // 配列＝すべて

export type PreviewBlock =
  | { readonly type: 'image'; readonly src: string; readonly alt?: string; readonly caption?: string }
  | { readonly type: 'html'; readonly content: string; readonly height?: number }
  | { readonly type: 'mermaid'; readonly content: string }
  | { readonly type: 'code'; readonly code: string; readonly lang?: string }
  | { readonly type: 'markdown'; readonly content: string };

export interface Option {
  readonly id: OptionId;
  readonly label: string;
  /** インライン Markdown */
  readonly description?: string;
  readonly image?: string;
  /** 選ぶと、自由記述の入力欄が出る */
  readonly other?: boolean;
  /** multi：これを選ぶと、ほかの選択が外れる（「特になし」） */
  readonly exclusive?: boolean;
  readonly pros?: readonly string[];
  readonly cons?: readonly string[];
  /** compare：プレビューの下の説明（ブロック Markdown） */
  readonly aside?: string;
  /** compare：1〜8 個 */
  readonly preview?: readonly PreviewBlock[];
}

export interface QuestionBase {
  readonly id: QuestionId;
  readonly sectionId: SectionId;
  /** インライン Markdown */
  readonly title: string;
  /** ブロック Markdown（表・画像・mermaid） */
  readonly description: string;
  readonly required: boolean;
  readonly allowPass: boolean;
  /** 「＋補足を書く」 */
  readonly comment: boolean;
  readonly showIf?: Condition;
  /** AI 専用（顧客に渡る HTML には入らない） */
  readonly intent?: string;
}

interface Recommendable {
  readonly recommended?: readonly OptionId[];
  readonly why?: string;
  readonly reversible?: boolean;
}

export interface SingleQuestion extends QuestionBase, Recommendable {
  readonly type: 'single';
  readonly options: readonly Option[];
  readonly style?: 'cards' | 'list' | 'dropdown';
}
export interface MultiQuestion extends QuestionBase, Recommendable {
  readonly type: 'multi';
  readonly options: readonly Option[];
  readonly min?: number;
  readonly max?: number;
}
export interface YesNoQuestion extends QuestionBase {
  readonly type: 'yesno';
  /** 固定：yes / no */
  readonly options: readonly [Option, Option];
}
export interface ScaleQuestion extends QuestionBase {
  readonly type: 'scale';
  readonly min: number;
  readonly max: number;
  readonly minLabel?: string;
  readonly maxLabel?: string;
  readonly labels?: readonly string[];
  readonly style: 'buttons' | 'stars' | 'slider';
}
export interface TextQuestion extends QuestionBase {
  readonly type: 'text';
  readonly multiline: boolean;
  readonly maxLength?: number;
  readonly minLength?: number;
  readonly placeholder?: string;
  readonly inputType?: 'text' | 'email' | 'tel' | 'url';
}
export interface NumberQuestion extends QuestionBase {
  readonly type: 'number';
  readonly unit?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}
export interface DateQuestion extends QuestionBase {
  readonly type: 'date';
}
export interface RankQuestion extends QuestionBase {
  readonly type: 'rank';
  readonly options: readonly Option[];
  /** 上位 N 個だけ */
  readonly top?: number;
}
export interface MatrixQuestion extends QuestionBase {
  readonly type: 'matrix';
  readonly rows: readonly Option[];
  readonly columns: readonly Option[];
  readonly multiple: boolean;
}
export interface AllocateQuestion extends QuestionBase {
  readonly type: 'allocate';
  readonly options: readonly Option[];
  readonly total: number;
  readonly step: number;
  readonly unit: string;
}
export interface ListQuestion extends QuestionBase {
  readonly type: 'list';
  readonly min?: number;
  readonly max: number;
  readonly placeholder?: string;
}
export interface CompareQuestion extends QuestionBase, Recommendable {
  readonly type: 'compare';
  /** 2〜8 案。すべて preview を持つ */
  readonly options: readonly Option[];
  readonly pick: 'one' | 'multi';
  /** 1〜4。省略（null）で自動 */
  readonly columns: 1 | 2 | 3 | 4 | null;
  /** AI モードで「別の案を見たい」を出す */
  readonly allowMore: boolean;
}
export interface InfoQuestion extends QuestionBase {
  readonly type: 'info';
  readonly tone: 'info' | 'tip' | 'warn';
}

export type Question =
  | SingleQuestion
  | MultiQuestion
  | YesNoQuestion
  | ScaleQuestion
  | TextQuestion
  | NumberQuestion
  | DateQuestion
  | RankQuestion
  | MatrixQuestion
  | AllocateQuestion
  | ListQuestion
  | CompareQuestion
  | InfoQuestion;

/** 答える質問（info 以外） */
export type AnswerableQuestion = Exclude<Question, InfoQuestion>;

export type QuestionOf<K extends QuestionType> = Extract<Question, { type: K }>;

export interface Section {
  readonly id: SectionId;
  readonly title: string;
  /** ブロック Markdown。AI モードでは、AI からのメッセージ */
  readonly description: string;
  readonly showIf?: Condition;
  /** AI モードで足された往復の番号（最初の定義は undefined） */
  readonly round?: number;
  readonly questions: readonly Question[];
}

export type Layout = 'question' | 'section' | 'all';

/** 検査済みのアンケート。`parseSurvey` だけが作る */
export interface Survey {
  readonly format: 'oshiete.survey/1';
  readonly id: SurveyId;
  readonly title: string;
  readonly description: string;
  readonly version: string;
  readonly round: number;
  readonly parent?: { readonly id: string; readonly round: number };
  readonly returnTo: string;
  readonly thanks: string;
  readonly layout: Layout;
  readonly theme: { readonly accent?: string };
  readonly comments: boolean;
  readonly askRespondent: boolean;
  readonly estimateMinutes: number | null;
  readonly sections: readonly Section[];
  /** 全質問（定義の順）。`sections` から作った、読み取り専用の索引 */
  readonly questions: readonly Question[];
}

export interface SurveyIssue {
  /** 例: `sections[0].questions[2](pain).options[1].label` */
  readonly path: string;
  readonly message: string;
}

export interface ParsedSurvey {
  readonly survey: Survey;
  readonly warnings: readonly SurveyIssue[];
}

/** 1 画面ぶんの質問（`pagesOf`）。`key` は、画面の位置を覚えるための安定した文字列（質問 id を `,` でつないだもの） */
export interface Page {
  readonly key: string;
  readonly sectionId: SectionId;
  readonly questionIds: readonly QuestionId[];
}

/** 顧客に渡す形：AI 専用のキーを取り除いた、生の定義（parseSurvey に、そのまま渡せる） */
export type CustomerSurveyJson = Readonly<Record<string, unknown>>;
export type { SurveyHash };

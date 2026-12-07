// 回答の型。`AnswerSheet` は不変（変更は answers/sheet.ts の関数が、新しい値を返す）。
import type { OptionId, Percent, QuestionId, SurveyHash } from '../ids';

export type PassKind = 'unknown' | 'declined';

export type AnswerValue =
  | string
  | number
  | readonly string[]
  | Readonly<Record<string, string | number | readonly string[]>>;

/** compare のプレビューに立てる、位置つきコメント */
export interface Pin {
  readonly opt: OptionId;
  /** option.preview の添字 */
  readonly block: number;
  readonly x: Percent;
  readonly y: Percent;
  readonly text: string;
}

/** 1 つの質問への回答。値が空でも、notes・pins・comment・pass だけを持ちうる */
export interface Answer {
  readonly value?: AnswerValue;
  /** 「その他」の自由記述 */
  readonly other?: string;
  readonly comment?: string;
  /** 「わからない」「答えたくない」。値より優先 */
  readonly pass?: PassKind;
  /** compare：案ごとの意見 */
  readonly notes?: Readonly<Record<string, string>>;
  /** compare：ピン（最大 50） */
  readonly pins?: readonly Pin[];
}

/** 値・「その他」・pass を含まない、回答への書き足し（補足・案ごとの意見・ピン）。値・pass は、`setValue`・`togglePass` で直す */
export type AnswerNotes = Pick<Answer, 'comment' | 'notes' | 'pins'>;

export interface AnswerSheet {
  readonly answers: Readonly<Record<string, Answer>>;
  readonly respondent: string;
  readonly startedAt: string | null;
  readonly updatedAt: string | null;
  /** 確認画面で「完了」を押した */
  readonly finished: boolean;
}

/** 'answered' 回答・'partial' 途中・'unknown' わからない・'declined' 答えたくない・'unanswered' 未回答・'skipped' 条件で非表示 */
export const ANSWER_STATUSES = ['answered', 'partial', 'unknown', 'declined', 'unanswered', 'skipped'] as const;
export type AnswerStatus = (typeof ANSWER_STATUSES)[number];
export type ValueState = 'empty' | 'partial' | 'complete';

/** 回答ファイル（`.md` 末尾の JSON ／ `.json`）の 1 件 */
export interface AnswerEntry {
  readonly id: string;
  readonly section?: string;
  readonly type: string;
  readonly question: string;
  readonly status: AnswerStatus;
  readonly value?: AnswerValue;
  readonly text?: string;
  /** 入力の形の誤りの理由（`status` は `partial`）。古い回答ファイルには無い */
  readonly invalid?: string;
  readonly other?: string;
  readonly comment?: string;
  readonly notes?: Readonly<Record<string, string>>;
  readonly pins?: readonly (Pin & { readonly where: string })[];
}

export interface AnswersDoc {
  readonly format: 'oshiete.answers/1';
  readonly survey: {
    readonly id: string;
    readonly title: string;
    readonly round: number;
    readonly hash?: SurveyHash | string;
    readonly version?: string;
  };
  readonly respondent?: { readonly name: string };
  readonly status: 'complete' | 'partial';
  readonly progress: {
    readonly total: number;
    readonly requiredMissing: number;
    readonly answered: number;
    readonly unknown: number;
    readonly declined: number;
    readonly partial: number;
    readonly unanswered: number;
    readonly skipped: number;
  };
  readonly startedAt?: string;
  readonly updatedAt?: string;
  readonly exportedAt: string;
  readonly answers: readonly AnswerEntry[];
}

export interface ImportResult {
  readonly sheet: AnswerSheet;
  /** 定義にない id・型の違う質問 */
  readonly ignored: readonly string[];
  readonly surveyMismatch: boolean;
  readonly hashMismatch: boolean;
}

export type { QuestionId };

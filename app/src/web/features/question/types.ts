// 質問のコンポーネントの共通の形（種類ごとに 1 ファイル。registry.tsx に、種類 → コンポーネントを並べる）。
// 画面は、`survey.sections[i].questions[j]…` と、内部をたどらず、この props だけを受ける（docs/design-principles.md の 3）。

import type { ComponentType } from 'react';
import type {
  Answer,
  AnswerNotes,
  AnswerValue,
  Question,
  QuestionId,
  QuestionOf,
  QuestionType,
  Result,
} from '../../../shared';
import type { ApiFailure } from '../session/api';

export interface AnswerActions {
  /** 値を入れる（pass は外れる）。undefined で、値を消す */
  setValue(value: AnswerValue | undefined): void;
  setOther(text: string): void;
  /** notes・pins・comment など、ほかの部分を直す */
  patch(patch: AnswerNotes): void;
}

/** AI モードのときだけ non-null */
export interface LiveContext {
  /** compare の「別の案を見たい」。pendingMore の間は、スケルトンを出す。送れなければ、失敗を返す（返事待ちは、外れている） */
  requestMore(question: QuestionId, count: number, prompt: string): Promise<Result<true, ApiFailure>>;
  pendingMore: { question: QuestionId; count: number } | null;
}

export interface QuestionViewProps<Q extends Question = Question> {
  question: Q;
  answer: Answer | undefined;
  actions: AnswerActions;
  live: LiveContext | null;
  /** 「Q3」の番号（info は null） */
  number: number | null;
}

export type QuestionViews = { [K in QuestionType]: ComponentType<QuestionViewProps<QuestionOf<K>>> };

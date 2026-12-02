// 回答の状態判定。画面の警告・確認画面・書き出し・followup が、同じ関数を呼ぶ（ここ 1 か所）。
import type { QuestionId } from '../ids';
import { computeVisible } from '../survey/condition';
import { isAnswerable, kindOf } from '../survey/kinds';
import type { Question, Survey } from '../survey/types';
import type { Answer, AnswerSheet, AnswerStatus } from './types';

/** 質問の条件が満たされている状態（答えた・わからない・答えたくない） */
export const isSatisfied = (status: AnswerStatus): boolean =>
  status === 'answered' || status === 'unknown' || status === 'declined';

/** 回答の状態（条件で隠れた質問の `skipped` は、ここでは返さない。`buildAnswersDoc` が付ける）。入力の誤りは `partial` */
export function statusOf(q: Question, a: Answer | undefined): AnswerStatus {
  if (a?.pass) return a.pass;
  const state = kindOf(q).stateOf(q, a);
  return state === 'complete' ? 'answered' : state === 'partial' ? 'partial' : 'unanswered';
}

/** 入力の形の誤りの理由（誤りがなければ null）。「わからない」「答えたくない」のときは、値が残っていても誤りではない */
export function invalidOf(q: Question, a: Answer | undefined): string | null {
  if (a?.pass) return null;
  return kindOf(q).invalidReason?.(q, a) ?? null;
}

/** 必須の質問が、まだ満たされていない理由（満たされていれば null）。途中の回答は、必須でなくても理由を返す（入力の誤りの理由が先） */
export function problemOf(q: Question, a: Answer | undefined): string | null {
  const status = statusOf(q, a);
  if (isSatisfied(status)) return null;
  if (status === 'partial') return invalidOf(q, a) ?? kindOf(q).reasonOf(q, a);
  return q.required ? '答えてください' : null;
}

/**
 * 「次へ」「完了」が、先へ進ませない理由（進んでよければ null）。必須の質問が、空・途中のときと、
 * 入力の形の誤りのあるとき（必須でなくても）は、止める。必須でない質問の途中（誤りではない）は、進める。
 */
export function blockingProblemOf(q: Question, a: Answer | undefined): string | null {
  const problem = problemOf(q, a);
  if (problem === null) return null;
  return q.required || invalidOf(q, a) !== null ? problem : null;
}

/** 表示中の質問のうち、必須で、まだ満たされていないものの id（定義の順） */
export function missingRequired(
  s: Survey,
  visible: Readonly<Record<string, boolean>>,
  answers: AnswerSheet['answers'],
): readonly QuestionId[] {
  return s.questions
    .filter((q) => isAnswerable(q) && visible[q.id] && q.required && problemOf(q, answers[q.id]) !== null)
    .map((q) => q.id);
}

/** 回答の文字表現（`.md`・確認画面・digest が共有する、値の文字だけ） */
export const answerText = (q: Question, a: Answer | undefined): string => kindOf(q).textOf(q, a);

/** 表示中の質問だけの、進み具合。`answered` は、わからない・答えたくない を含む。`partial`（途中・入力の誤りを含む）は、`answered` に入らない */
export interface Progress {
  readonly answered: number;
  readonly partial: number;
  readonly total: number;
  readonly requiredMissing: number;
}

export function progressOf(s: Survey, sheet: AnswerSheet): Progress {
  const visible = computeVisible(s, sheet);
  let total = 0;
  let answered = 0;
  let partial = 0;
  let requiredMissing = 0;
  for (const q of s.questions) {
    if (!isAnswerable(q) || !visible[q.id]) continue;
    total++;
    const a = sheet.answers[q.id];
    const status = statusOf(q, a);
    if (isSatisfied(status)) answered++;
    else if (status === 'partial') partial++;
    if (q.required && problemOf(q, a)) requiredMissing++;
  }
  return { answered, partial, total, requiredMissing };
}

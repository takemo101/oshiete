import { kindOf } from './kinds';
import type { Question, Survey } from './types';

/** 質問の一覧から求める、所要時間（分）の見込み。1 分未満は 1 分 */
export function minutesFor(questions: readonly Question[]): number {
  let seconds = 0;
  for (const q of questions) seconds += kindOf(q).seconds(q);
  return Math.max(1, Math.ceil(seconds / 60));
}

/** 所要時間（分）。定義に `estimateMinutes` があればそれ、なければ質問から見積もる */
export function estimateMinutes(s: Pick<Survey, 'estimateMinutes' | 'questions'>): number {
  return s.estimateMinutes ?? minutesFor(s.questions);
}

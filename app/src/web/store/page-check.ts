// 「次へ」の検査：ページの質問を見て、進ませない理由（警告）と、進むが知らせたいこと（途中のまま）を決める。純粋な関数。
import { blockingProblemOf, isAnswerable, type Page, problemOf, type Question, type QuestionId } from '../../shared';
import type { AppState } from './state';

export interface PageCheck {
  /** 警告を出す質問 → 理由 */
  readonly errors: Readonly<Record<string, string>>;
  readonly firstError: QuestionId | null;
  /** 進むときに知らせる、最初の「途中のまま」 */
  readonly note: string | null;
}

export function checkPage(page: Page, s: Pick<AppState, 'questions' | 'visible' | 'sheet' | 'numbers'>): PageCheck {
  const errors: Record<string, string> = {};
  let firstError: QuestionId | null = null;
  let note: string | null = null;
  for (const id of page.questionIds) {
    const q: Question | undefined = s.questions.get(id);
    if (!q || !isAnswerable(q) || !s.visible[id]) continue;
    const answer = s.sheet.answers[id];
    // 入力の誤りは、必須でなくても進ませない（空欄・「わからない」は誤りではない）
    const blocking = blockingProblemOf(q, answer);
    if (blocking !== null) {
      errors[id] = blocking;
      firstError ??= id;
      continue;
    }
    const problem = problemOf(q, answer);
    if (problem !== null) note ??= `Q${s.numbers[id]} は、途中のまま進みました（${problem}）`;
  }
  return { errors, firstError, note };
}

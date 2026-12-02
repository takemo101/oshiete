// 「質問の一覧」の表示用の行：節ごとに、質問の状態・理由・数を集める（広い一覧と細いレールが、同じ集計を使う）。
// 状態の判定は shared の `statusOf`・`problemOf`（画面の警告・確認画面・書き出しと同じ。ここで複製しない）。
import { type AnswerSheet, type AnswerStatus, isSatisfied, problemOf, type Question, statusOf } from '../../../shared';
import type { OutlineGroup } from '../../store/navigation';

export interface OutlineRow {
  readonly question: Question;
  readonly status: AnswerStatus;
  /** 満たされていない理由（途中のときに、読み上げ・ツールチップへ。なければ null） */
  readonly problem: string | null;
}

export interface OutlineSection {
  readonly group: OutlineGroup;
  readonly rows: readonly OutlineRow[];
  /** 答えた（わからない・答えたくないを含む）数 */
  readonly answered: number;
  /** 必須で、まだ満たされていない数 */
  readonly requiredMissing: number;
}

export function outlineSections(groups: readonly OutlineGroup[], sheet: AnswerSheet): OutlineSection[] {
  return groups.map((group) => {
    const rows = group.questions.map((question): OutlineRow => {
      const answer = sheet.answers[question.id];
      return { question, status: statusOf(question, answer), problem: problemOf(question, answer) };
    });
    return {
      group,
      rows,
      answered: rows.filter((r) => isSatisfied(r.status)).length,
      requiredMissing: rows.filter((r) => r.question.required && r.problem !== null).length,
    };
  });
}

/**
 * `item` が、`container`（スクロールする枠）の中で見える位置になるように、枠だけをスクロールする（ページは、動かさない）。
 * `inset`：枠の上端に重なる固定の見出しの高さ
 */
export function revealWithin(container: HTMLElement, item: HTMLElement, inset = 0): void {
  const frame = container.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  if (box.top < frame.top + inset) container.scrollTop += box.top - frame.top - inset - 8;
  else if (box.bottom > frame.bottom) container.scrollTop += box.bottom - frame.bottom + 8;
}

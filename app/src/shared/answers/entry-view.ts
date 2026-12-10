// 回答 1 件の、画面に出す全体（状態・本文・補足・途中の理由）。確認画面（web）と管理画面の回答の詳細が、同じ決めで描くための土台。
// 入力は、回答ファイルの 1 件（`AnswerEntry`）と、定義の質問。サーバーが返す `AnswersDoc` からも、画面の回答シートから作った `buildAnswersDoc` からも、同じ形で作れる。

import { isAnswerable, kindOf } from '../survey/kinds';
import { questionIndex } from '../survey/questions';
import type { Question, Survey } from '../survey/types';
import type { AnswerEntry, AnswerStatus, AnswersDoc } from './types';
import type { AnswerView } from './view';
import { answerViewOf } from './view-of';

/** 状態ごとの、読み上げ・タグの文字 */
export const STATUS_LABEL: Readonly<Record<AnswerStatus, string>> = {
  answered: '回答済み',
  partial: '途中',
  unknown: 'わからない',
  declined: '答えたくない',
  unanswered: '未回答',
  skipped: '対象外',
};

/** 見た目の調子：ok＝回答済み・warn＝途中（まだ残りがある）・danger＝入力の誤り・muted＝わからない／答えたくない／未回答／対象外 */
export type EntryTone = 'ok' | 'warn' | 'danger' | 'muted';

export interface EntryView {
  readonly id: string;
  readonly status: AnswerStatus;
  /** タグの文字。入力の誤りは「入力の誤り」 */
  readonly statusLabel: string;
  readonly tone: EntryTone;
  /** 回答の中身。見せるものがなければ null（わからない・答えたくない・未回答・対象外） */
  readonly body: AnswerView | null;
  /** 補足 */
  readonly comment: string | undefined;
  /** 途中（`partial`）の理由（入力の誤りは、その理由）。途中でなければ undefined */
  readonly problem: string | undefined;
}

/** 回答のうち、`reasonOf` が見るもの（`clean` した値と「その他」の内容） */
const answerOfEntry = (e: AnswerEntry) => ({ value: e.value, other: e.other });

export function entryViewOf(q: Question, e: AnswerEntry): EntryView {
  const answered = e.status === 'answered' || e.status === 'partial';
  // 種類の見せ方がなければ（外から来た値が合わないとき）、書き出した文字を、そのまま見せる
  const body = answerViewOf(q, e) ?? (answered && e.text ? ({ kind: 'quote', text: e.text } as const) : null);
  const invalid = e.status === 'partial' && e.invalid !== undefined;
  return {
    id: e.id,
    status: e.status,
    statusLabel: invalid ? '入力の誤り' : STATUS_LABEL[e.status],
    tone: invalid ? 'danger' : e.status === 'answered' ? 'ok' : e.status === 'partial' ? 'warn' : 'muted',
    body,
    comment: e.comment,
    problem: e.status === 'partial' ? (e.invalid ?? kindOf(q).reasonOf(q, answerOfEntry(e))) : undefined,
  };
}

/** 回答ファイルの中身（`AnswersDoc`）の、質問ごとの見せ方（回答ファイルの順。定義にない質問・答えない質問は、含めない） */
export function entryViewsOf(survey: Survey, doc: AnswersDoc): readonly EntryView[] {
  const questions = questionIndex(survey);
  return doc.answers.flatMap((e) => {
    const q = questions.get(e.id);
    return q !== undefined && isAnswerable(q) ? [entryViewOf(q, e)] : [];
  });
}

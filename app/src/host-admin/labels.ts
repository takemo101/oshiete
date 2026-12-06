// 画面に出す名前（状態・モード・回答の状態）。
import type { Share, SurveySummary } from './api';
import type { IconName } from './icons';

export type Tone = 'ok' | 'warn' | 'danger' | 'neutral';

export interface Label {
  readonly text: string;
  readonly tone: Tone;
  readonly icon: IconName;
  /** 回答者から見て、何が起きるか */
  readonly meaning: string;
}

/** 一覧に出す状態：公開中・参照のみ・期限切れ・閲覧禁止 */
export function statusLabel(s: Pick<SurveySummary, 'status' | 'effectiveStatus' | 'expired'>): Label {
  if (s.effectiveStatus === 'hidden') {
    return { text: '閲覧禁止', tone: 'danger', icon: 'hidden', meaning: '回答者は入れません（回答は残っています）' };
  }
  if (s.effectiveStatus === 'closed') {
    return s.expired && s.status === 'open'
      ? { text: '期限切れ', tone: 'warn', icon: 'expired', meaning: '期限が過ぎたため、回答者は読むだけです' }
      : { text: '参照のみ', tone: 'warn', icon: 'closed', meaning: '回答者は、自分の回答を読むだけです' };
  }
  return { text: '公開中', tone: 'ok', icon: 'open', meaning: '回答者は、答えて提出できます' };
}

/** 共同回答（1 つの回答を、全員で編集する） */
export const isCollaborative = (survey: Pick<SurveySummary, 'share'>): boolean => survey.share === 'collaborate';

/** 共同回答の件数：「共同回答 1 件」（部屋は 1 つなので、0 か 1） */
export const roomCountLabel = (c: { readonly total: number }): string => `共同回答 ${c.total} 件`;

/** 共同回答の状態：誰かが提出していれば「提出済み」 */
export const roomStateLabel = (c: { readonly submitted: number; readonly partial: number }): string =>
  c.submitted > 0 ? '提出済み' : c.partial > 0 ? '途中' : '回答なし';

/** 共同回答に書いた人：「書いた人：田中、鈴木」。いなければ空 */
export const contributorsLabel = (names: readonly string[]): string =>
  names.length === 0 ? '' : `書いた人：${names.join('、')}`;

const SHARE_LABEL: Readonly<Record<Share, string>> = { distribute: '配布', collaborate: '共同回答' };
export const shareLabel = (share: Share): string => SHARE_LABEL[share];

/** 並べる順：公開中・参照のみ（期限切れを含む）・閲覧禁止 */
const ORDER = { open: 0, closed: 1, hidden: 2 } as const;
export const sortSurveys = (list: readonly SurveySummary[]): SurveySummary[] =>
  list.toSorted(
    (a, b) => ORDER[a.effectiveStatus] - ORDER[b.effectiveStatus] || b.updatedAt.localeCompare(a.updatedAt),
  );

/** 回答ファイルの状態（`status`）。知らない値は、そのまま出す */
const ANSWER_STATUS: Readonly<Record<string, string>> = {
  answered: '回答済み',
  partial: '途中',
  unknown: 'わからない',
  declined: '答えたくない',
  unanswered: '未回答',
  skipped: '条件で非表示',
};
export const answerStatusLabel = (status: string): string => ANSWER_STATUS[status] ?? status;

/** 提出した人の割合（0〜1）。回答者がいなければ 0 */
export const submittedRatio = (c: { readonly total: number; readonly submitted: number }): number =>
  c.total === 0 ? 0 : c.submitted / c.total;

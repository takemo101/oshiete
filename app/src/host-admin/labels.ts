// 画面に出す名前（状態・モード・回答の状態）。
import type { Share, SurveySummary } from './api';

export type Tone = 'ok' | 'warn' | 'danger' | 'neutral';

export interface Label {
  readonly text: string;
  readonly tone: Tone;
}

/** 一覧に出す状態：公開中・参照のみ・期限切れ・閲覧禁止 */
export function statusLabel(s: Pick<SurveySummary, 'status' | 'effectiveStatus' | 'expired'>): Label {
  if (s.effectiveStatus === 'hidden') return { text: '閲覧禁止', tone: 'danger' };
  if (s.effectiveStatus === 'closed')
    return s.expired && s.status === 'open' ? { text: '期限切れ', tone: 'warn' } : { text: '参照のみ', tone: 'warn' };
  return { text: '公開中', tone: 'ok' };
}

const SHARE_LABEL: Readonly<Record<Share, string>> = { distribute: '配布', collaborate: '共同回答' };
export const shareLabel = (share: Share): string => SHARE_LABEL[share];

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

// 招待者の状態（導出）：`revoked`＞`submitted`＞`expired`＞`answering`＞`opened`＞`unopened`（最初に当てはまるもの。提出済みは、期限が過ぎても `submitted`：誰が出したかを、見失わない）。
import type { ResponseMark, StoredInvite, StoredSurvey } from './types';

export const INVITE_STATUSES = ['unopened', 'opened', 'answering', 'submitted', 'revoked', 'expired'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

const passed = (deadline: string | null, now: string): boolean =>
  deadline !== null && Date.parse(deadline) <= Date.parse(now);

/** その人の実効の期限：アンケートの期限と、招待者の期限の、早いほう（片方だけなら、それ） */
export function inviteDeadline(
  survey: Pick<StoredSurvey, 'deadline'>,
  invite: Pick<StoredInvite, 'expiresAt'>,
): string | null {
  const { deadline } = survey;
  const { expiresAt } = invite;
  if (deadline === null) return expiresAt;
  if (expiresAt === null) return deadline;
  return Date.parse(expiresAt) < Date.parse(deadline) ? expiresAt : deadline;
}

export function inviteStatus(
  invite: StoredInvite,
  mark: Pick<ResponseMark, 'submittedAt'> | undefined,
  survey: Pick<StoredSurvey, 'deadline'>,
  now: string,
): InviteStatus {
  if (invite.revokedAt !== null) return 'revoked';
  if (mark?.submittedAt != null) return 'submitted';
  if (passed(inviteDeadline(survey, invite), now)) return 'expired';
  if (mark !== undefined) return 'answering';
  if (invite.firstOpenedAt !== null) return 'opened';
  return 'unopened';
}

export type InviteTally = { readonly total: number } & Readonly<Record<InviteStatus, number>>;

export function tallyInvites(statuses: readonly InviteStatus[]): InviteTally {
  const count: Record<InviteStatus, number> = {
    unopened: 0,
    opened: 0,
    answering: 0,
    submitted: 0,
    revoked: 0,
    expired: 0,
  };
  for (const s of statuses) count[s]++;
  return { total: statuses.length, ...count };
}

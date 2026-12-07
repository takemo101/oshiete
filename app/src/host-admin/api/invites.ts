// 招待者の応答の型と parse。
import { asCount, asString, isRecord, nullableString, oneOf, parseList } from './parse';

export const INVITE_STATUSES = ['revoked', 'expired', 'submitted', 'answering', 'opened', 'unopened'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

/** 招待者の 1 人（URL・token は、含まない） */
export interface Invitee {
  readonly id: string;
  readonly name: string;
  readonly status: InviteStatus;
  readonly createdAt: string;
  readonly expiresAt: string | null;
  readonly firstOpenedAt: string | null;
  readonly lastOpenedAt: string | null;
  readonly openCount: number;
  readonly submittedAt: string | null;
  readonly revokedAt: string | null;
}

function parseInvitee(v: unknown): Invitee | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const name = asString(v.name);
  const status = oneOf(INVITE_STATUSES, v.status);
  const createdAt = asString(v.createdAt);
  const expiresAt = nullableString(v.expiresAt);
  const firstOpenedAt = nullableString(v.firstOpenedAt);
  const lastOpenedAt = nullableString(v.lastOpenedAt);
  const openCount = asCount(v.openCount);
  const submittedAt = nullableString(v.submittedAt);
  const revokedAt = nullableString(v.revokedAt);
  return id === undefined ||
    name === undefined ||
    status === undefined ||
    createdAt === undefined ||
    expiresAt === undefined ||
    firstOpenedAt === undefined ||
    lastOpenedAt === undefined ||
    openCount === undefined ||
    submittedAt === undefined ||
    revokedAt === undefined
    ? undefined
    : { id, name, status, createdAt, expiresAt, firstOpenedAt, lastOpenedAt, openCount, submittedAt, revokedAt };
}

export function parseInvitees(v: unknown): readonly Invitee[] | undefined {
  return isRecord(v) ? parseList(v.invites, parseInvitee) : undefined;
}

/** 発行・再発行の応答の 1 人（URL は、この応答にだけ出る） */
export interface IssuedInvite {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly expiresAt: string | null;
}

function parseIssued(v: unknown): IssuedInvite | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const name = asString(v.name);
  const url = asString(v.url);
  const expiresAt = nullableString(v.expiresAt);
  return id === undefined || name === undefined || url === undefined || url === '' || expiresAt === undefined
    ? undefined
    : { id, name, url, expiresAt };
}

/** `201 {invites:[{id,name,url,expiresAt}]}` */
export function parseIssuedList(v: unknown): readonly IssuedInvite[] | undefined {
  return isRecord(v) ? parseList(v.invites, parseIssued) : undefined;
}

/** 再発行の応答 `{id,name,url}` */
export const parseReissued = parseIssued;

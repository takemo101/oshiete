// アンケートの一覧・公開・パスワードの応答の型と parse。
import { asCount, asString, isRecord, oneOf, optionalString, parseList } from './parse';

export const SHARES = ['distribute', 'collaborate'] as const;
export type Share = (typeof SHARES)[number];

/** アクセス方式：password＝パスワードで入る（既定）・invite＝招待者ごとの専用 URL（記名） */
export const ACCESSES = ['password', 'invite'] as const;
export type Access = (typeof ACCESSES)[number];

export const STATUSES = ['open', 'closed', 'hidden'] as const;
export type Status = (typeof STATUSES)[number];

export interface RespondentCounts {
  readonly total: number;
  readonly submitted: number;
  readonly partial: number;
}

export interface InviteCounts {
  readonly total: number;
  readonly unopened: number;
  readonly opened: number;
  readonly answering: number;
  readonly submitted: number;
  readonly revoked: number;
  readonly expired: number;
}

export interface SurveySummary {
  readonly id: string;
  readonly title: string;
  readonly share: Share;
  readonly access: Access;
  /** 招待のアンケートだけ */
  readonly invites: InviteCounts | undefined;
  readonly status: Status;
  /** 回答者から見た状態（期限切れは `closed`） */
  readonly effectiveStatus: Status;
  readonly expired: boolean;
  /** 参照のみのとき、回答者に出す一言（なければ空） */
  readonly closeMessage: string;
  readonly deadline: string | null;
  readonly hash: string;
  readonly hasPassword: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly respondents: RespondentCounts;
}

export interface PublishResult {
  readonly url: string;
  readonly hash: string;
  readonly created: boolean;
  /** ランダムに作ったときだけ。1 回だけ見せる */
  readonly password: string | undefined;
}

export interface PasswordResult {
  readonly password: string | undefined;
}

export function parseCounts(v: unknown): RespondentCounts | undefined {
  if (!isRecord(v)) return undefined;
  const total = asCount(v.total);
  const submitted = asCount(v.submitted);
  const partial = asCount(v.partial);
  return total === undefined || submitted === undefined || partial === undefined
    ? undefined
    : { total, submitted, partial };
}

function parseInviteCounts(v: unknown): InviteCounts | undefined {
  if (!isRecord(v)) return undefined;
  const total = asCount(v.total);
  const unopened = asCount(v.unopened);
  const opened = asCount(v.opened);
  const answering = asCount(v.answering);
  const submitted = asCount(v.submitted);
  const revoked = asCount(v.revoked);
  const expired = asCount(v.expired);
  return total === undefined ||
    unopened === undefined ||
    opened === undefined ||
    answering === undefined ||
    submitted === undefined ||
    revoked === undefined ||
    expired === undefined
    ? undefined
    : { total, unopened, opened, answering, submitted, revoked, expired };
}

function parseSurveySummary(v: unknown): SurveySummary | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const title = asString(v.title);
  const share = oneOf(SHARES, v.share);
  const status = oneOf(STATUSES, v.status);
  const effectiveStatus = oneOf(STATUSES, v.effectiveStatus);
  const deadline = v.deadline === null ? null : asString(v.deadline);
  const hash = asString(v.hash);
  const createdAt = asString(v.createdAt);
  const updatedAt = asString(v.updatedAt);
  const respondents = parseCounts(v.respondents);
  const closeMessage = v.closeMessage === undefined || v.closeMessage === null ? '' : asString(v.closeMessage);
  // 古い応答（access なし）は、password
  const access = v.access === undefined ? 'password' : oneOf(ACCESSES, v.access);
  const invites = v.invites === undefined ? undefined : parseInviteCounts(v.invites);
  if (
    id === undefined ||
    title === undefined ||
    share === undefined ||
    access === undefined ||
    (v.invites !== undefined && invites === undefined) ||
    status === undefined ||
    effectiveStatus === undefined ||
    deadline === undefined ||
    hash === undefined ||
    typeof v.hasPassword !== 'boolean' ||
    typeof v.expired !== 'boolean' ||
    closeMessage === undefined ||
    createdAt === undefined ||
    updatedAt === undefined ||
    respondents === undefined
  ) {
    return undefined;
  }
  return {
    id,
    title,
    share,
    access,
    invites,
    status,
    effectiveStatus,
    expired: v.expired,
    closeMessage,
    deadline,
    hash,
    hasPassword: v.hasPassword,
    createdAt,
    updatedAt,
    respondents,
  };
}

export const parseSurveyList = (v: unknown): readonly SurveySummary[] | undefined => parseList(v, parseSurveySummary);

/** `{ok:true, password?}`（パスワードは、ランダムに作ったときだけ） */
function parseOkBody(v: unknown): { readonly password: string | undefined } | undefined {
  if (!isRecord(v) || v.ok !== true) return undefined;
  const password = optionalString(v.password);
  return password === null ? undefined : { password };
}

export function parsePublishResult(v: unknown): PublishResult | undefined {
  const base = parseOkBody(v);
  if (base === undefined || !isRecord(v)) return undefined;
  const url = asString(v.url);
  const hash = asString(v.hash);
  if (url === undefined || hash === undefined || typeof v.created !== 'boolean') return undefined;
  return { url, hash, created: v.created, password: base.password };
}

export const parsePasswordResult = (v: unknown): PasswordResult | undefined => parseOkBody(v);

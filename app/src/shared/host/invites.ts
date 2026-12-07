// 招待者（`access: 'invite'`）：管理者の操作（追加・再発行・取り消し・変更・削除・一覧）と、回答者の入り口（URL の token・クッキー）。
// URL（token）は、追加・再発行の応答にだけ出る（保存するのは、ハッシュだけ）。token・ハッシュは、ログ・エラーに出さない。
import type { SurveyId } from '../ids';
import { isObject } from '../json';
import { fail, ok, type Result } from '../result';
import type { HostError } from './errors';
import { type InviteId, parseInviteId, pidOfInvite } from './ids';
import { type InviteStatus, type InviteTally, inviteDeadline, inviteStatus, tallyInvites } from './invite-status';
import { hashInviteToken, isInviteTokenFormat, newInviteId, newInviteToken } from './invite-token';
import { parseLabel } from './label';
import type { HostCore } from './ports';
import { parseDeadline } from './publish';
import { isThrottled, throttleKey, UNLOCK_LIMIT } from './throttle';
import type { ResponseMark, StoredInvite, StoredSurvey } from './types';

/** 1 回の追加の上限 */
export const INVITES_PER_REQUEST = 200;
/** 1 アンケートの上限 */
export const INVITES_PER_SURVEY = 1000;

const invalid = (path: string, message: string): Result<never, HostError> =>
  fail({ kind: 'invalid-input', issues: [{ path, message }] });

/** 招待のアンケート（ないものは not-found、パスワードのアンケートは not-invite-survey） */
async function inviteSurveyOf(core: HostCore, id: SurveyId): Promise<Result<StoredSurvey, HostError>> {
  const survey = await core.repo.getSurvey(id);
  if (survey === undefined) return fail({ kind: 'not-found' });
  return survey.access === 'invite' ? ok(survey) : fail({ kind: 'not-invite-survey' });
}

async function inviteOf(core: HostCore, id: SurveyId, rawInvite: string): Promise<Result<StoredInvite, HostError>> {
  const parsed = parseInviteId(rawInvite);
  const found = parsed.ok ? await core.repo.getInvite(id, parsed.value) : undefined;
  return found === undefined ? fail({ kind: 'invite-not-found' }) : ok(found);
}

/* ---------- 管理者：一覧 ---------- */

/** 管理者の一覧の 1 行。token・URL は、含まない */
export interface AdminInvite {
  readonly id: InviteId;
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

/** 回答の印を、`pid`（招待者の回答は、招待者の ID）で引けるようにする（招待者ごとに、全部を走査しない） */
const marksByPid = (marks: readonly ResponseMark[]): ReadonlyMap<string, ResponseMark> =>
  new Map(marks.map((m) => [m.pid, m]));

export function adminInviteOf(
  invite: StoredInvite,
  mark: ResponseMark | undefined,
  survey: Pick<StoredSurvey, 'deadline'>,
  now: string,
): AdminInvite {
  return {
    id: invite.id,
    name: invite.name,
    status: inviteStatus(invite, mark, survey, now),
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    firstOpenedAt: invite.firstOpenedAt,
    lastOpenedAt: invite.lastOpenedAt,
    openCount: invite.openCount,
    submittedAt: mark?.submittedAt ?? null,
    revokedAt: invite.revokedAt,
  };
}

/** 招待者の一覧（作成順）。状態は、回答の印から導く */
export async function listInvitesAdmin(
  core: HostCore,
  id: SurveyId,
): Promise<Result<{ invites: readonly AdminInvite[]; tally: InviteTally }, HostError>> {
  const found = await inviteSurveyOf(core, id);
  if (!found.ok) return found;
  const [invites, marks] = await Promise.all([core.repo.listInvites(id), core.repo.listResponseMarks(id)]);
  const now = core.clock.now();
  const byPid = marksByPid(marks);
  const rows = invites.map((i) => adminInviteOf(i, byPid.get(pidOfInvite(i.id)), found.value, now));
  return ok({ invites: rows, tally: tallyInvites(rows.map((r) => r.status)) });
}

/** 招待のアンケートの、人数の内訳（一覧の行に付ける） */
export async function inviteTallyOf(core: HostCore, survey: StoredSurvey): Promise<InviteTally> {
  const [invites, marks] = await Promise.all([
    core.repo.listInvites(survey.id),
    core.repo.listResponseMarks(survey.id),
  ]);
  const now = core.clock.now();
  const byPid = marksByPid(marks);
  return tallyInvites(invites.map((i) => inviteStatus(i, byPid.get(pidOfInvite(i.id)), survey, now)));
}

/* ---------- 管理者：追加・再発行 ---------- */

/** 発行した直後だけ、URL を作れる（token の平文を持つ） */
export interface IssuedInvite {
  readonly invite: StoredInvite;
  readonly token: string;
}

async function issue(
  core: HostCore,
  surveyId: SurveyId,
  name: string,
  expiresAt: string | null,
): Promise<IssuedInvite> {
  const token = newInviteToken(core.random);
  return {
    token,
    invite: {
      id: newInviteId(core.random),
      surveyId,
      name,
      tokenHash: await hashInviteToken(token),
      tokenVersion: 1,
      createdAt: core.clock.now(),
      expiresAt,
      firstOpenedAt: null,
      lastOpenedAt: null,
      openCount: 0,
      revokedAt: null,
    },
  };
}

/**
 * 招待者を追加する。body `{names: string[], expiresAt?: string|null}`。名前は、前後の空白を除く。
 * 名前の不正は `invalid-name`、重複（本文の中・すでにいる人との間）は `duplicate-name`：どちらも、1 人も作らない。
 */
export async function addInvites(
  core: HostCore,
  id: SurveyId,
  rawBody: unknown,
): Promise<Result<readonly IssuedInvite[], HostError>> {
  if (!isObject(rawBody)) return invalid('', '本文が、JSON のオブジェクトではありません');
  const { names: rawNames, expiresAt: rawExpires } = rawBody;
  if (!Array.isArray(rawNames) || rawNames.length === 0)
    return invalid('names', '名前の配列（1 人以上）にしてください');
  if (rawNames.length > INVITES_PER_REQUEST)
    return invalid('names', `1 回に追加できるのは ${INVITES_PER_REQUEST} 人までです`);
  const expiresAt = rawExpires === undefined ? ok(null) : parseDeadline(rawExpires, 'expiresAt');
  if (!expiresAt.ok) return expiresAt;
  const found = await inviteSurveyOf(core, id);
  if (!found.ok) return found;

  const names: string[] = [];
  const bad: string[] = [];
  for (const raw of rawNames) {
    const name = parseLabel(raw);
    if (name.ok) names.push(name.value);
    else bad.push(typeof raw === 'string' ? raw : String(raw));
  }
  if (bad.length > 0) return fail({ kind: 'invalid-name', names: bad });

  const existing = new Set((await core.repo.listInvites(id)).map((i) => i.name));
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const name of names) {
    if (existing.has(name) || seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  if (duplicates.size > 0) return fail({ kind: 'duplicate-name', names: [...duplicates] });
  if (existing.size + names.length > INVITES_PER_SURVEY) return fail({ kind: 'invite-limit', max: INVITES_PER_SURVEY });

  const issued: IssuedInvite[] = [];
  for (const name of names) issued.push(await issue(core, id, name, expiresAt.value));
  if (!(await core.repo.addInvites(issued.map((i) => i.invite)))) {
    // 同時に、同じ名前が足された（一意の制約）。1 人も作っていない
    const now = new Set((await core.repo.listInvites(id)).map((i) => i.name));
    return fail({ kind: 'duplicate-name', names: names.filter((n) => now.has(n)) });
  }
  return ok(issued);
}

/** URL の再発行：古い URL は、すぐ無効（token が変わる）。取り消しを外し、開封の記録は、リセット。回答は、残る */
export async function reissueInvite(
  core: HostCore,
  id: SurveyId,
  inviteId: string,
): Promise<Result<IssuedInvite, HostError>> {
  const survey = await inviteSurveyOf(core, id);
  if (!survey.ok) return survey;
  const found = await inviteOf(core, id, inviteId);
  if (!found.ok) return found;
  const token = newInviteToken(core.random);
  const invite: StoredInvite = {
    ...found.value,
    tokenHash: await hashInviteToken(token),
    tokenVersion: found.value.tokenVersion + 1,
    revokedAt: null,
    firstOpenedAt: null,
    lastOpenedAt: null,
    openCount: 0,
  };
  await core.repo.updateInvite(invite);
  return ok({ invite, token });
}

/** 取り消し：URL を無効にする（回答は、残る）。何度でも */
export async function revokeInvite(core: HostCore, id: SurveyId, inviteId: string): Promise<Result<true, HostError>> {
  const survey = await inviteSurveyOf(core, id);
  if (!survey.ok) return survey;
  const found = await inviteOf(core, id, inviteId);
  if (!found.ok) return found;
  if (found.value.revokedAt === null) {
    await core.repo.updateInvite({
      ...found.value,
      revokedAt: core.clock.now(),
      tokenVersion: found.value.tokenVersion + 1,
    });
  }
  return ok(true);
}

/** 名前・期限の変更。body `{name?, expiresAt?}`（`expiresAt: null` は、アンケートの期限に従う） */
export async function patchInvite(
  core: HostCore,
  id: SurveyId,
  inviteId: string,
  rawBody: unknown,
): Promise<Result<true, HostError>> {
  if (!isObject(rawBody)) return invalid('', '本文が、JSON のオブジェクトではありません');
  if (rawBody.name === undefined && rawBody.expiresAt === undefined) return invalid('', 'name か expiresAt が必要です');
  const survey = await inviteSurveyOf(core, id);
  if (!survey.ok) return survey;
  const found = await inviteOf(core, id, inviteId);
  if (!found.ok) return found;
  let name = found.value.name;
  if (rawBody.name !== undefined) {
    const parsed = parseLabel(rawBody.name);
    if (!parsed.ok) return fail({ kind: 'invalid-name', names: [String(rawBody.name)] });
    name = parsed.value;
  }
  const expiresAt =
    rawBody.expiresAt === undefined ? ok(found.value.expiresAt) : parseDeadline(rawBody.expiresAt, 'expiresAt');
  if (!expiresAt.ok) return expiresAt;
  if (!(await core.repo.updateInvite({ ...found.value, name, expiresAt: expiresAt.value })))
    return fail({ kind: 'duplicate-name', names: [name] });
  return ok(true);
}

/** 削除：招待者と、その人の回答も消える */
export async function removeInvite(core: HostCore, id: SurveyId, inviteId: string): Promise<Result<true, HostError>> {
  const survey = await inviteSurveyOf(core, id);
  if (!survey.ok) return survey;
  const found = await inviteOf(core, id, inviteId);
  if (!found.ok) return found;
  await core.repo.deleteInvite(id, found.value.id);
  return ok(true);
}

/* ---------- 回答者：入り口 ---------- */

/** その人から見た、アンケート（期限は、アンケートと招待者の、早いほう） */
export const surveyForInvite = (survey: StoredSurvey, invite: StoredInvite): StoredSurvey => ({
  ...survey,
  deadline: inviteDeadline(survey, invite),
});

export interface InviteEntry {
  readonly survey: StoredSurvey;
  readonly invite: StoredInvite;
}

/**
 * URL（`/s/:id/i/:token`）で入る。知らない token・形の不正・別のアンケートの token は、区別せず `not-found`
 * （失敗は、IP ごとに数え、5 回/10 分を超えたら `throttled`。合っていても、受けない）。取り消された招待は `invite-revoked`。
 * 入れたら、開いた記録を残す。`hidden`・パスワードのアンケートは、`not-found`。
 */
export async function openInvite(
  core: HostCore,
  id: SurveyId,
  token: string,
  ip: string,
): Promise<Result<InviteEntry, HostError>> {
  const key = await throttleKey('invite', '-', ip);
  const nowMs = Date.parse(core.clock.now());
  if (await isThrottled(core.repo.attempts, key, nowMs, UNLOCK_LIMIT)) return fail({ kind: 'throttled' });
  const invite = isInviteTokenFormat(token)
    ? await core.repo.findInviteByTokenHash(await hashInviteToken(token))
    : undefined;
  if (invite === undefined || invite.surveyId !== id) {
    await core.repo.attempts.record(key, nowMs);
    return fail({ kind: 'not-found' });
  }
  const survey = await core.repo.getSurvey(id);
  if (survey === undefined || survey.status === 'hidden' || survey.access !== 'invite')
    return fail({ kind: 'not-found' });
  if (invite.revokedAt !== null) return fail({ kind: 'invite-revoked' });
  await core.repo.recordInviteOpen(id, invite.id, core.clock.now());
  return ok({ survey: surveyForInvite(survey, invite), invite });
}

/** クッキーの中身から、いまの招待者の行（`tokenVersion`・取り消しは、毎回、保存された行で確かめる）。使えなければ undefined */
export async function inviteForCookie(
  core: HostCore,
  survey: StoredSurvey,
  pass: { readonly iid: InviteId; readonly tv: number },
): Promise<InviteEntry | undefined> {
  const invite = await core.repo.getInvite(survey.id, pass.iid);
  if (invite === undefined || invite.tokenVersion !== pass.tv || invite.revokedAt !== null) return undefined;
  return { survey: surveyForInvite(survey, invite), invite };
}

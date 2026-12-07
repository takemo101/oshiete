// 管理者の読み取り：アンケートの一覧・回答の一覧・集計・全員分の表・回答の削除。
import { type Aggregate, type AnswersDoc, aggregate, buildAnswersDoc } from '../answers';
import type { SurveyHash, SurveyId } from '../ids';
import { fail, ok, type Result } from '../result';
import type { Survey } from '../survey';
import type { HostError } from './errors';
import { type Access, type PublishStatus, parseRid, pidOfInvite, type Rid, ROOM_PID, ridOf, type Share } from './ids';
import type { InviteTally } from './invite-status';
import { inviteTallyOf } from './invites';
import type { HostCore, RespondentCounts } from './ports';
import type { RoomPort } from './room';
import { surveyOf } from './stored-survey';
import { tableCsv } from './table';
import { effectiveStatus, isExpired, type StoredResponse, type StoredSurvey } from './types';

export interface AdminSurveyRow {
  readonly id: SurveyId;
  readonly title: string;
  readonly share: Share;
  /** 入り方：`password`（匿名。パスワード）・`invite`（記名。招待者の URL） */
  readonly access: Access;
  readonly status: PublishStatus;
  /** 回答者から見た状態（`hidden`＞`closed`／期限切れ＞`open`） */
  readonly effectiveStatus: PublishStatus;
  /** 期限が過ぎて、参照のみになっている */
  readonly expired: boolean;
  readonly closeMessage: string;
  readonly deadline: string | null;
  readonly hash: SurveyHash;
  readonly hasPassword: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly respondents: RespondentCounts;
  /** 招待のアンケートだけ：招待者の人数の内訳 */
  readonly invites?: InviteTally;
}

export function adminRow(
  s: StoredSurvey,
  respondents: RespondentCounts,
  now: string,
  invites?: InviteTally,
): AdminSurveyRow {
  return {
    id: s.id,
    title: s.title,
    share: s.share,
    access: s.access,
    status: s.status,
    effectiveStatus: effectiveStatus(s, now),
    expired: isExpired(s, now),
    closeMessage: s.closeMessage,
    deadline: s.deadline,
    hash: s.hash,
    // 招待のアンケートの passwordHash は、誰も知らない値（パスワードは、ない）
    hasPassword: s.access === 'password' && s.passwordHash !== null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    respondents,
    ...(invites === undefined ? {} : { invites }),
  };
}

async function rowOf(core: HostCore, s: StoredSurvey, now: string): Promise<AdminSurveyRow> {
  const respondents = await core.repo.countResponses(s.id);
  return adminRow(s, respondents, now, s.access === 'invite' ? await inviteTallyOf(core, s) : undefined);
}

export async function listAdminSurveys(core: HostCore): Promise<readonly AdminSurveyRow[]> {
  const now = core.clock.now();
  const surveys = await core.repo.listSurveys();
  return Promise.all(surveys.map((s) => rowOf(core, s, now)));
}

/** アンケート 1 つの行（一覧の 1 行と同じ） */
export async function getAdminSurvey(core: HostCore, id: SurveyId): Promise<Result<AdminSurveyRow, HostError>> {
  const stored = await core.repo.getSurvey(id);
  return stored === undefined ? fail({ kind: 'not-found' }) : ok(await rowOf(core, stored, core.clock.now()));
}

export interface AdminResponse {
  readonly rid: Rid;
  /** 招待のアンケートだけ：招待者の名前（記名） */
  readonly name?: string;
  readonly status: 'submitted' | 'partial';
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly doc: AnswersDoc;
  /** 共同回答の 1 件（`rid:"room"`）だけ：書いた人の名前（重複なし・新しい順） */
  readonly contributors?: readonly string[];
}

/** `name`：招待のアンケートの、招待者の名前（回答ファイルの回答者名も、これにする） */
const adminResponseOf = (
  survey: Survey,
  stored: StoredSurvey,
  r: StoredResponse,
  name: string | undefined,
): AdminResponse => ({
  rid: ridOf(r.pid),
  ...(name === undefined ? {} : { name }),
  status: r.submittedAt === null ? 'partial' : 'submitted',
  updatedAt: r.updatedAt,
  submittedAt: r.submittedAt,
  doc: buildAnswersDoc(survey, name === undefined ? r.sheet : { ...r.sheet, respondent: name }, {
    hash: stored.hash,
    now: r.updatedAt,
  }),
});

/** 保存されたアンケートと、その回答（`hidden` でも、管理者には見える） */
async function loaded(
  core: HostCore,
  id: SurveyId,
): Promise<Result<{ stored: StoredSurvey; survey: Survey; responses: readonly AdminResponse[] }, HostError>> {
  const stored = await core.repo.getSurvey(id);
  if (stored === undefined) return fail({ kind: 'not-found' });
  const survey = surveyOf(stored);
  const names =
    stored.access === 'invite'
      ? new Map((await core.repo.listInvites(id)).map((i) => [pidOfInvite(i.id), i.name]))
      : undefined;
  const responses = (await core.repo.listResponses(id)).map((r) =>
    adminResponseOf(survey, stored, r, names?.get(r.pid)),
  );
  return ok({ stored, survey, responses });
}

export interface AdminDefinition {
  /** 管理者の定義（intent を含む）。公開したときの JSON そのまま */
  readonly definition: unknown;
  readonly hash: SurveyHash;
}

/** 書き出し用の定義（`hidden` でも、管理者には見える） */
export async function adminDefinition(core: HostCore, id: SurveyId): Promise<Result<AdminDefinition, HostError>> {
  const stored = await core.repo.getSurvey(id);
  return stored === undefined ? fail({ kind: 'not-found' }) : ok({ definition: stored.definition, hash: stored.hash });
}

export interface AdminResponses {
  /** 管理者の定義（intent を含む） */
  readonly survey: unknown;
  readonly hash: SurveyHash;
  readonly share: Share;
  readonly responses: readonly AdminResponse[];
}

/** 共同回答の 1 件に、書いた人の名前を足す（部屋が持っている） */
async function withContributors(
  rooms: Pick<RoomPort, 'snapshot'>,
  stored: StoredSurvey,
  responses: readonly AdminResponse[],
): Promise<readonly AdminResponse[]> {
  if (stored.share !== 'collaborate' || !responses.some((r) => r.rid === ridOf(ROOM_PID))) return responses;
  const { contributors } = await rooms.snapshot(stored.id);
  return responses.map((r) => (r.rid === ridOf(ROOM_PID) ? { ...r, contributors } : r));
}

export async function adminResponses(
  core: HostCore,
  rooms: Pick<RoomPort, 'snapshot'>,
  id: SurveyId,
): Promise<Result<AdminResponses, HostError>> {
  const got = await loaded(core, id);
  if (!got.ok) return got;
  const { stored, responses } = got.value;
  return ok({
    survey: stored.definition,
    hash: stored.hash,
    share: stored.share,
    responses: await withContributors(rooms, stored, responses),
  });
}

/** 回答の 1 ページ。`after`＝前のページの最後の `rid`（`nextCursor`）。`nextCursor` があれば、続きがある */
export async function adminResponsePage(
  core: HostCore,
  rooms: Pick<RoomPort, 'snapshot'>,
  id: SurveyId,
  opts: { readonly limit: number; readonly after?: string },
): Promise<Result<{ responses: readonly AdminResponse[]; nextCursor?: string; total: number }, HostError>> {
  const all = await adminResponses(core, rooms, id);
  if (!all.ok) return all;
  const list = all.value.responses;
  let start = 0;
  if (opts.after !== undefined) {
    const at = list.findIndex((r) => r.rid === opts.after);
    if (at < 0)
      return fail({
        kind: 'invalid-input',
        issues: [{ path: 'cursor', message: '続きの位置（cursor）が、正しくありません' }],
      });
    start = at + 1;
  }
  const page = list.slice(start, start + opts.limit);
  const last = page.at(-1);
  return ok({
    responses: page,
    total: list.length,
    ...(last !== undefined && start + opts.limit < list.length ? { nextCursor: last.rid } : {}),
  });
}

const countsOf = (responses: readonly AdminResponse[]): RespondentCounts => {
  const submitted = responses.filter((r) => r.status === 'submitted').length;
  return { total: responses.length, submitted, partial: responses.length - submitted };
};

export interface AdminAggregate {
  readonly respondents: RespondentCounts;
  readonly questions: readonly Aggregate[];
}

/** 集計（回答者は、`rid` で区別する。途中の回答も、数える） */
export async function adminAggregate(core: HostCore, id: SurveyId): Promise<Result<AdminAggregate, HostError>> {
  const got = await loaded(core, id);
  if (!got.ok) return got;
  const { survey, responses } = got.value;
  return ok({
    respondents: countsOf(responses),
    questions: aggregate(
      survey,
      responses.map((r) => ({ who: r.name ?? r.rid, doc: r.doc })),
    ),
  });
}

export async function adminTable(core: HostCore, id: SurveyId): Promise<Result<string, HostError>> {
  const got = await loaded(core, id);
  return got.ok
    ? ok(tableCsv(got.value.survey, got.value.responses, { named: got.value.stored.access === 'invite' }))
    : got;
}

/** 回答 1 件の削除。`rid`（`pid` の先頭 8 文字）で指す */
export async function removeResponse(core: HostCore, id: SurveyId, rid: string): Promise<Result<true, HostError>> {
  const parsed = parseRid(rid);
  if (!parsed.ok) return fail({ kind: 'response-not-found' });
  if ((await core.repo.getSurvey(id)) === undefined) return fail({ kind: 'not-found' });
  const matches = (await core.repo.listResponses(id)).filter((r) => ridOf(r.pid) === parsed.value);
  const [only] = matches;
  if (only === undefined || matches.length > 1) return fail({ kind: 'response-not-found' });
  await core.repo.deleteResponse(id, only.pid);
  return ok(true);
}

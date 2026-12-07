// 管理者の書き込み：公開・更新・パスワードの変更・公開の状態（`open` ⇄ `closed` ⇄ `hidden`）の切り替え・削除。
// 本文は、境界で一度だけ parse する。失敗は `Result`。

import type { SurveyId } from '../ids';
import { isObject, isString } from '../json';
import { fail, ok, type Result } from '../result';
import type { Survey, SurveyIssue } from '../survey';
import { hashSurvey, parseSurvey } from '../survey';
import { utf8 } from './encoding';
import type { HostError } from './errors';
import { ACCESSES, SHARES } from './ids';
import { generatePassword, hashPassword, PASSWORD_MAX, unknownPasswordHash } from './password';
import type { HostCore } from './ports';
import type { StoredSurvey } from './types';
import { effectiveStatus } from './types';

/** 保存する定義の大きさの上限（D1 の 1 行は、2MB まで） */
export const DEFINITION_MAX_BYTES = 1_800_000;
export const CLOSE_MESSAGE_MAX = 1000;

const invalid = (path: string, message: string): Result<never, HostError> =>
  fail({ kind: 'invalid-input', issues: [{ path, message }] });

type PasswordChoice = { readonly kind: 'set'; readonly value: string } | { readonly kind: 'none' };

/** `password`・`noPassword`。どちらもなければ undefined */
function parsePasswordChoice(body: Readonly<Record<string, unknown>>): Result<PasswordChoice | undefined, HostError> {
  const { password, noPassword } = body;
  if (noPassword !== undefined && typeof noPassword !== 'boolean')
    return invalid('noPassword', 'true か false にしてください');
  if (password !== undefined && password !== null) {
    if (!isString(password) || password === '' || [...password].length > PASSWORD_MAX)
      return invalid('password', `1〜${PASSWORD_MAX} 字の文字列にしてください`);
    if (noPassword === true) return invalid('noPassword', 'password と一緒には、指定できません');
    return ok({ kind: 'set', value: password });
  }
  return ok(noPassword === true ? { kind: 'none' } : undefined);
}

/** ISO 8601 の日時を、正規の形（UTC）にする。`null` は、期限なし */
export function parseDeadline(v: unknown, path: string): Result<string | null, HostError> {
  if (v === null) return ok(null);
  if (!isString(v) || !/^\d{4}-\d{2}-\d{2}/.test(v))
    return invalid(path, 'ISO 8601 の日時（例: 2026-12-31T23:59:00+09:00）か null にしてください');
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? invalid(path, '日時として読めません') : ok(new Date(ms).toISOString());
}

const asBody = (raw: unknown): Result<Readonly<Record<string, unknown>>, HostError> =>
  isObject(raw) ? ok(raw) : invalid('', '本文が、JSON のオブジェクトではありません');

const surveyIssues = (issues: readonly SurveyIssue[]): HostError => ({
  kind: 'invalid-input',
  issues: issues.map((i) => ({ path: `survey${i.path ? `.${i.path}` : ''}`, message: i.message })),
});

/** 指定がなければ、ランダムなパスワードを作る（作ったものは、`generated`） */
function withGenerated(
  choice: PasswordChoice | undefined,
  core: HostCore,
): { readonly effective: PasswordChoice; readonly generated: string | undefined } {
  if (choice !== undefined) return { effective: choice, generated: undefined };
  const generated = generatePassword(core.random);
  return { effective: { kind: 'set', value: generated }, generated };
}

async function passwordHashOf(choice: PasswordChoice, core: HostCore): Promise<string | null> {
  return choice.kind === 'none' ? null : hashPassword(choice.value, core.random);
}

/** 定義の検査（公開・差し替えで同じ）：`parseSurvey` → 対象の ID との照合 → 大きさ。`where`＝ID の食い違いを報せる位置と、文面の呼び名 */
function checkDefinition(
  definition: unknown,
  id: SurveyId,
  where: { readonly path: string; readonly label: string },
): Result<Survey, HostError> {
  const parsed = parseSurvey(definition);
  if (!parsed.ok) return fail(surveyIssues(parsed.errors));
  const { survey } = parsed.value;
  if (survey.id !== id) return invalid(where.path, `${where.label}（${id}）と、定義の id（${survey.id}）が違います`);
  const bytes = utf8(JSON.stringify(definition)).length;
  if (bytes > DEFINITION_MAX_BYTES) return fail({ kind: 'too-large', bytes, max: DEFINITION_MAX_BYTES });
  return ok(survey);
}

export interface Published {
  readonly survey: StoredSurvey;
  readonly created: boolean;
  /** ランダムに作ったときだけ（この応答に、1 回だけ出す） */
  readonly password?: string;
}

/**
 * 公開・更新。body `{survey, share, password?, noPassword?, deadline?}`。
 * 回答がある定義が変わる（hash が違う）ときは、`force` がなければ失敗。`share` は、作ったあと変えられない。
 * パスワード：作るときは、省略するとランダムに作る（`noPassword` で、なし）。更新では、指定したときだけ変える。
 * `access`（`password` 既定・`invite`）：作ったあと変えられない。`invite` は `distribute` とだけ組み合わせ、`password`・`noPassword` は、使わない（無視する）。
 */
export async function publishSurvey(
  core: HostCore,
  id: SurveyId,
  rawBody: unknown,
  opts: { readonly force: boolean },
): Promise<Result<Published, HostError>> {
  const body = asBody(rawBody);
  if (!body.ok) return body;
  const share = SHARES.find((s) => s === body.value.share);
  if (share === undefined) return invalid('share', `${SHARES.join(' か ')} のどちらかにしてください`);
  const access = body.value.access === undefined ? undefined : ACCESSES.find((a) => a === body.value.access);
  if (body.value.access !== undefined && access === undefined)
    return invalid('access', `${ACCESSES.join(' か ')} のどちらかにしてください`);
  if (access === 'invite' && share !== 'distribute')
    return invalid('access', '招待（invite）は、配布（share: distribute）とだけ組み合わせられます');
  // 招待では、パスワードを使わない：指定されても、読まない
  const choice = access === 'invite' ? ok(undefined) : parsePasswordChoice(body.value);
  if (!choice.ok) return choice;
  const deadline = body.value.deadline === undefined ? ok(undefined) : parseDeadline(body.value.deadline, 'deadline');
  if (!deadline.ok) return deadline;

  const definition = body.value.survey;
  const checked = checkDefinition(definition, id, { path: 'survey.id', label: 'URL の id' });
  if (!checked.ok) return checked;
  const survey = checked.value;

  const hash = hashSurvey(definition);
  const now = core.clock.now();
  const existing = await core.repo.getSurvey(id);
  if (existing === undefined) {
    const { effective, generated: password } = withGenerated(choice.value, core);
    const stored: StoredSurvey = {
      id,
      title: survey.title,
      share,
      access: access ?? 'password',
      definition,
      hash,
      status: 'open',
      closeMessage: '',
      deadline: deadline.value ?? null,
      passwordHash: access === 'invite' ? unknownPasswordHash(core.random) : await passwordHashOf(effective, core),
      passwordVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    await core.repo.putSurvey(stored);
    return ok({
      survey: stored,
      created: true,
      ...(password !== undefined && access !== 'invite' ? { password } : {}),
    });
  }

  if (existing.share !== share) return fail({ kind: 'share-changed', current: existing.share });
  if (access !== undefined && existing.access !== access)
    return fail({ kind: 'access-changed', current: existing.access });
  if (existing.hash !== hash && !opts.force) {
    const { total } = await core.repo.countResponses(id);
    if (total > 0) return fail({ kind: 'definition-changed', responses: total });
  }
  const changed: StoredSurvey = {
    ...existing,
    title: survey.title,
    definition,
    hash,
    deadline: deadline.value === undefined ? existing.deadline : deadline.value,
    ...(choice.value && existing.access === 'password'
      ? { passwordHash: await passwordHashOf(choice.value, core), passwordVersion: existing.passwordVersion + 1 }
      : {}),
    updatedAt: now,
  };
  await core.repo.putSurvey(changed);
  return ok({ survey: changed, created: false });
}

async function existingOf(core: HostCore, id: SurveyId): Promise<Result<StoredSurvey, HostError>> {
  const found = await core.repo.getSurvey(id);
  return found === undefined ? fail({ kind: 'not-found' }) : ok(found);
}

/**
 * 定義の差し替え：**回答が 1 件もないときだけ**（`has-responses`）。`id`・`share`・`access`・期限・パスワードは、変えない。
 * 招待のアンケートは、招待者がいても、回答がなければ差し替えられる。
 */
export async function replaceDefinition(
  core: HostCore,
  id: SurveyId,
  definition: unknown,
): Promise<Result<StoredSurvey, HostError>> {
  const checked = checkDefinition(definition, id, { path: 'definition.id', label: '対象の id' });
  if (!checked.ok) return checked;
  const survey = checked.value;
  const found = await existingOf(core, id);
  if (!found.ok) return found;
  const { total } = await core.repo.countResponses(id);
  if (total > 0) return fail({ kind: 'has-responses', responses: total });
  const changed: StoredSurvey = {
    ...found.value,
    title: survey.title,
    definition,
    hash: hashSurvey(definition),
    updatedAt: core.clock.now(),
  };
  await core.repo.putSurvey(changed);
  return ok(changed);
}

/** 期限の変更だけ（公開の状態は、変えない）。`null` で、期限なし */
export async function setDeadline(
  core: HostCore,
  id: SurveyId,
  rawDeadline: unknown,
): Promise<Result<StoredSurvey, HostError>> {
  const deadline = parseDeadline(rawDeadline, 'deadline');
  if (!deadline.ok) return deadline;
  const found = await existingOf(core, id);
  if (!found.ok) return found;
  const changed: StoredSurvey = { ...found.value, deadline: deadline.value, updatedAt: core.clock.now() };
  await core.repo.putSurvey(changed);
  return ok(changed);
}

/** パスワードの変更（`passwordVersion` が上がり、入っていた回答者のクッキーは、無効になる）。body `{password?, noPassword?}`：どちらもなければ、ランダムに作る */
export async function changePassword(
  core: HostCore,
  id: SurveyId,
  rawBody: unknown,
): Promise<Result<{ survey: StoredSurvey; password?: string }, HostError>> {
  const body = asBody(rawBody);
  if (!body.ok) return body;
  const choice = parsePasswordChoice(body.value);
  if (!choice.ok) return choice;
  const found = await existingOf(core, id);
  if (!found.ok) return found;
  if (found.value.access === 'invite') return fail({ kind: 'not-password-survey' });
  const { effective, generated: password } = withGenerated(choice.value, core);
  const changed: StoredSurvey = {
    ...found.value,
    passwordHash: await passwordHashOf(effective, core),
    passwordVersion: found.value.passwordVersion + 1,
    updatedAt: core.clock.now(),
  };
  await core.repo.putSurvey(changed);
  return ok({ survey: changed, ...(password !== undefined ? { password } : {}) });
}

/** 参照のみにする（公開停止）。body `{message?}`＝回答者に出す一言 */
export async function closeSurvey(
  core: HostCore,
  id: SurveyId,
  rawBody: unknown,
): Promise<Result<StoredSurvey, HostError>> {
  const body = asBody(rawBody ?? {});
  if (!body.ok) return body;
  const { message } = body.value;
  if (message !== undefined && (!isString(message) || message.length > CLOSE_MESSAGE_MAX))
    return invalid('message', `${CLOSE_MESSAGE_MAX} 字以内の文字列にしてください`);
  const found = await existingOf(core, id);
  if (!found.ok) return found;
  const changed: StoredSurvey = {
    ...found.value,
    status: 'closed',
    closeMessage: message ?? '',
    updatedAt: core.clock.now(),
  };
  await core.repo.putSurvey(changed);
  return ok(changed);
}

/** 閲覧禁止にする（回答は残る） */
export async function hideSurvey(core: HostCore, id: SurveyId): Promise<Result<StoredSurvey, HostError>> {
  const found = await existingOf(core, id);
  if (!found.ok) return found;
  const changed: StoredSurvey = { ...found.value, status: 'hidden', updatedAt: core.clock.now() };
  await core.repo.putSurvey(changed);
  return ok(changed);
}

/** 公開に戻す。body `{deadline?}`：指定すれば変える（`null` で、期限なし） */
export async function reopenSurvey(
  core: HostCore,
  id: SurveyId,
  rawBody: unknown,
): Promise<Result<StoredSurvey, HostError>> {
  const body = asBody(rawBody ?? {});
  if (!body.ok) return body;
  const deadline = body.value.deadline === undefined ? ok(undefined) : parseDeadline(body.value.deadline, 'deadline');
  if (!deadline.ok) return deadline;
  const found = await existingOf(core, id);
  if (!found.ok) return found;
  const changed: StoredSurvey = {
    ...found.value,
    status: 'open',
    closeMessage: '',
    deadline: deadline.value === undefined ? found.value.deadline : deadline.value,
    updatedAt: core.clock.now(),
  };
  await core.repo.putSurvey(changed);
  return ok(changed);
}

/** 削除（回答も消える）。`confirm` が id と同じでなければ、消さない */
export async function removeSurvey(
  core: HostCore,
  id: SurveyId,
  confirm: string | undefined,
): Promise<Result<true, HostError>> {
  if (confirm !== id) return fail({ kind: 'confirm-required', id });
  const found = await existingOf(core, id);
  if (!found.ok) return found;
  await core.repo.deleteSurvey(id);
  return ok(true);
}

/** 公開の状態の要約（応答に付ける） */
export const publishState = (s: StoredSurvey, now: string) => ({
  access: s.access,
  status: s.status,
  effectiveStatus: effectiveStatus(s, now),
  deadline: s.deadline,
});

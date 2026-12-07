// 回答者の操作：入る（アンケートの存在・パスワード）・自分の回答を読む・保存する・提出する。
// 回答者は、パスワードのアンケートでは匿名：`pid`（クッキーの中のランダムな ID）だけを持つ。名前・IP は、回答と結びつけない。
// 招待のアンケートは記名：`pid` は招待者の ID（`inv_…`）。
import type { AnswerSheet } from '../answers';
import type { SurveyId } from '../ids';
import { fail, ok, type Result } from '../result';
import { parseStateBody } from '../session';
import { type CustomerSurveyJson, stripForCustomer } from '../survey';
import type { HostError } from './errors';
import type { Pid } from './ids';
import { PASSWORD_MAX, verifyPassword } from './password';
import type { HostCore } from './ports';
import { surveyOf } from './stored-survey';
import { isThrottled, throttleKey, UNLOCK_LIMIT } from './throttle';
import { effectiveStatus, isExpired, type StoredSurvey } from './types';

/** 回答者が入れるアンケート。ないものと、閲覧禁止（`hidden`）は、区別しない（どちらも not-found） */
export async function openForRespondent(core: HostCore, id: SurveyId): Promise<Result<StoredSurvey, HostError>> {
  const found = await core.repo.getSurvey(id);
  return found === undefined || found.status === 'hidden' ? fail({ kind: 'not-found' }) : ok(found);
}

/**
 * パスワードの検査。失敗は記録して、`(sid, IP)` ごとに 10 分で 5 回を超えたら、（合っていても）受けない。
 * パスワードなしのアンケートは、検査なしで通る。
 */
export async function unlockSurvey(
  core: HostCore,
  id: SurveyId,
  password: unknown,
  ip: string,
): Promise<Result<StoredSurvey, HostError>> {
  const opened = await openForRespondent(core, id);
  if (!opened.ok) return opened;
  const survey = opened.value;
  // 招待のアンケートには、パスワードの入り口がない（存在しないものと同じ）
  if (survey.access === 'invite') return fail({ kind: 'not-found' });
  if (survey.passwordHash === null) return ok(survey);
  const key = await throttleKey('unlock', id, ip);
  const nowMs = Date.parse(core.clock.now());
  if (await isThrottled(core.repo.attempts, key, nowMs, UNLOCK_LIMIT)) return fail({ kind: 'throttled' });
  if (typeof password !== 'string' || [...password].length > PASSWORD_MAX || password === '') {
    await core.repo.attempts.record(key, nowMs);
    return fail({ kind: 'wrong-password' });
  }
  if (!(await verifyPassword(password, survey.passwordHash))) {
    await core.repo.attempts.record(key, nowMs);
    return fail({ kind: 'wrong-password' });
  }
  return ok(survey);
}

export interface RespondentMeta {
  /** 参照のみ（公開停止、または期限切れ）：書けない */
  readonly closed: boolean;
  /** 管理者の一言（公開停止のときだけ） */
  readonly closeMessage: string;
  /** 期限が過ぎて、参照のみになった */
  readonly expired: boolean;
  readonly mode: 'host';
  readonly share: StoredSurvey['share'];
  readonly deadline: string | null;
  readonly submitted: boolean;
  readonly submittedAt: string | null;
}

export interface RespondentState {
  /** 顧客向けの定義（`stripForCustomer` 済み） */
  readonly survey: CustomerSurveyJson;
  readonly hash: string;
  readonly state: AnswerSheet | null;
  readonly meta: RespondentMeta;
}

/** 回答者に見せる、アンケートの状態（配布・共同回答で同じ）。`submittedAt`＝提出の時刻（まだなら null） */
export function respondentMeta(survey: StoredSurvey, now: string, submittedAt: string | null): RespondentMeta {
  return {
    closed: effectiveStatus(survey, now) !== 'open',
    closeMessage: survey.status === 'closed' ? survey.closeMessage : '',
    expired: isExpired(survey, now),
    mode: 'host',
    share: survey.share,
    deadline: survey.deadline,
    submitted: submittedAt !== null,
    submittedAt,
  };
}

/**
 * 自分の回答の状態。`respondent`：招待のとき、招待者の名前（記名：回答者名は、名前に固定。名前を直しても、いまの名前）。
 */
export async function respondentState(
  core: HostCore,
  survey: StoredSurvey,
  pid: Pid,
  respondent?: string,
): Promise<RespondentState> {
  const mine = await core.repo.getResponse(survey.id, pid);
  return {
    survey: stripForCustomer(survey.definition),
    hash: survey.hash,
    state: mine === undefined ? null : respondent === undefined ? mine.sheet : { ...mine.sheet, respondent },
    meta: respondentMeta(survey, core.clock.now(), mine?.submittedAt ?? null),
  };
}

export interface Saved {
  readonly updatedAt: string;
  readonly submittedAt: string | null;
}

/**
 * 自動保存（`submit: false`）・提出（`submit: true`）。提出は、必須が足りなくても受け付け、`buildAnswersDoc` の状態を、そのまま記録する。
 * 何度でも（締め切りまで）上書きできる。参照のみ・期限切れは `closed`。
 */
export async function saveResponse(
  core: HostCore,
  survey: StoredSurvey,
  pid: Pid,
  body: unknown,
  opts: { readonly submit: boolean; readonly respondent?: string },
): Promise<Result<Saved, HostError>> {
  const now = core.clock.now();
  if (effectiveStatus(survey, now) !== 'open') return fail({ kind: 'closed' });
  const sheet = parseStateBody(surveyOf(survey), body, now);
  if (!sheet.ok) return fail({ kind: 'invalid-input', issues: sheet.errors });
  // 招待（記名）：回答者名は、招待者の名前に固定する
  const named = opts.respondent === undefined ? sheet.value : { ...sheet.value, respondent: opts.respondent };
  const existing = await core.repo.getResponse(survey.id, pid);
  const submittedAt = opts.submit ? now : (existing?.submittedAt ?? null);
  await core.repo.putResponse({
    surveyId: survey.id,
    pid,
    sheet: named,
    startedAt: existing?.startedAt ?? now,
    updatedAt: now,
    submittedAt,
  });
  return ok({ updatedAt: now, submittedAt });
}

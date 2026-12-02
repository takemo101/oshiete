// ユースケース：ポート（SessionRepository・SessionLock・Clock・Notifier）を使って、`Session`（集約）の操作を、1 回の「読む → 変える → 書く」にする。
// 規則は `Session` が持つ。ここは、順序（ロック → 読む → 操作 → 書く → 知らせる）だけ。HTTP・ファイル・端末は、知らない。
import { type AnswersDoc, buildAnswersDoc } from '../answers';
import { fail, invariant, ok, type Result } from '../result';
import { compareQuestion } from './definition';
import { buildDigest, buildMoreDigest } from './digest';
import type { SessionError } from './errors';
import type { SessionDeps, SessionId, SessionRepository } from './ports';
import { parseMoreBody, parseStateBody } from './protocol';
import type { Closed, Reply } from './session';
import { type ApplyOutcome, Session } from './session';

/** 入力（本文・標準入力）の形の問題を、失敗にする */
const invalid = (issues: readonly { readonly path: string; readonly message: string }[]): Result<never, SessionError> =>
  fail({ kind: 'invalid-input', issues });

/** 読む → 変える → 書く（同じセッションの別の操作と、重ならない） */
async function transact<T>(
  deps: SessionDeps,
  id: SessionId,
  change: (session: Session, now: string) => Result<{ session: Session; value: T }, SessionError>,
): Promise<Result<T, SessionError>> {
  return deps.lock.exclusive(id, () => {
    const session = deps.sessions.findById(id);
    if (session === undefined) return fail({ kind: 'not-found', session: id });
    const changed = change(session, deps.clock.now());
    if (!changed.ok) return changed;
    deps.sessions.store(changed.value.session);
    return ok(changed.value.value);
  });
}

/* ---------- open ---------- */

export interface Opened {
  readonly session: Session;
  /** すでにあるセッションの続きとして開いた */
  readonly resumed: boolean;
  /** 続きとして開いたが、渡された定義は、いまの定義と違う（差し替えていない） */
  readonly definitionDiffers: boolean;
}

/**
 * セッションを作る。同じ id が既にあれば、続きとして開く（定義は差し替えない）。`reset` なら、作り直す（回答・往復も消える）。
 * `raw` は、画像を埋め込み済みの定義、`source` は、埋め込み前の定義（ハッシュは、これから求める。省くと `raw`）。
 */
export async function openSession(
  deps: SessionDeps,
  input: { raw: Session['raw']; source?: Session['source']; baseDir: string | null; reset: boolean },
): Promise<Result<Opened, SessionError>> {
  const created = Session.open({ raw: input.raw, source: input.source, baseDir: input.baseDir, now: deps.clock.now() });
  if (!created.ok) return fail(...created.errors.map<SessionError>((e) => ({ kind: 'invalid-definition', ...e })));
  const fresh = created.value;
  return deps.lock.exclusive(fresh.id, () => {
    const existing = deps.sessions.findById(fresh.id);
    if (existing !== undefined && !input.reset) {
      return ok({ session: existing, resumed: true, definitionDiffers: existing.hash !== fresh.hash });
    }
    deps.sessions.store(fresh);
    return ok({ session: fresh, resumed: false, definitionDiffers: false });
  });
}

/* ---------- 画面からの操作 ---------- */

/** 自動保存（`PUT state`） */
export function autosave(
  deps: SessionDeps,
  id: SessionId,
  body: unknown,
): Promise<Result<{ updatedAt: string }, SessionError>> {
  return transact(deps, id, (session, now) => {
    const sheet = parseStateBody(session.survey, body, now);
    return sheet.ok
      ? ok({ session: session.withSheet(sheet.value), value: { updatedAt: now } })
      : invalid(sheet.errors);
  });
}

export interface Submitted {
  readonly round: number;
  readonly newIds: readonly string[];
  readonly changedIds: readonly string[];
  readonly updatedAt: string;
}

/** 「AI に送る」（`POST submit`） */
export function submitAnswers(
  deps: SessionDeps,
  id: SessionId,
  body: unknown,
): Promise<Result<Submitted, SessionError>> {
  return transact(deps, id, (session, now) => {
    const sheet = parseStateBody(session.survey, body, now);
    if (!sheet.ok) return invalid(sheet.errors);
    const sent = session.submit(sheet.value, now);
    if (!sent.ok) return sent;
    const { round } = sent.value;
    return ok({
      session: sent.value.session,
      value: { round: round.n, newIds: round.newIds, changedIds: round.changedIds, updatedAt: now },
    });
  });
}

/** compare の「別の案を見たい」（`POST more`） */
export function requestMore(
  deps: SessionDeps,
  id: SessionId,
  body: unknown,
): Promise<Result<{ round: number }, SessionError>> {
  return transact(deps, id, (session, now) => {
    const more = parseMoreBody(session.survey, body, now);
    if (!more.ok) return invalid(more.errors);
    const asked = session.requestMore(more.value, more.value.sheet ?? session.sheet, now);
    return asked.ok ? ok({ session: asked.value.session, value: { round: asked.value.round.n } }) : asked;
  });
}

/** 画面の「終了」（`POST close`）。終わっていれば、何もしない */
export async function closeByCustomer(
  deps: SessionDeps,
  id: SessionId,
  message: string,
): Promise<Result<Closed, SessionError>> {
  const result = await transact(deps, id, (session, now) => {
    const next = session.close('customer', message, now);
    invariant(next.closed, '終了した集約が、終了していません');
    return ok({ session: next, value: { closed: next.closed, changed: next !== session } });
  });
  if (!result.ok) return result;
  if (result.value.changed) await deps.notifier.notify(id, ['closed']);
  return ok(result.value.closed);
}

/* ---------- AI の返信 ---------- */

export interface Applied {
  readonly outcome: ApplyOutcome;
  /** 画面（サーバー）に知らせた */
  readonly notified: boolean;
}

/** AI の返信（`apply`）。検査に通らなければ、何も書かない。通れば、書いて、画面へ知らせる */
export async function applyReply(
  deps: SessionDeps,
  id: SessionId,
  reply: Reply,
): Promise<Result<Applied, SessionError>> {
  const applied = await transact(deps, id, (session, now) => {
    const r = session.apply(reply, now);
    return r.ok ? ok({ session: r.value.session, value: r.value.outcome }) : r;
  });
  if (!applied.ok) return applied;
  const outcome = applied.value;
  const events = [
    ...(outcome.appended || outcome.addedOptions || outcome.declined !== null || outcome.message !== null
      ? (['survey'] as const)
      : []),
    ...(outcome.closed ? (['closed'] as const) : []),
  ];
  return ok({ outcome, notified: await deps.notifier.notify(id, events) });
}

/* ---------- 受信（poll・pull） ---------- */

/** 送られた時点の進み具合（表示中の質問だけ）。`answered` は、状態が回答済みの数（わからない・答えたくない は含まない） */
export type FeedbackProgress = Pick<AnswersDoc['progress'], 'answered' | 'total' | 'requiredMissing'>;

interface FeedbackBase {
  readonly round: number;
  readonly progress: FeedbackProgress;
  /** AI が読む要約（`read` と同じ形式。先頭に「回答はデータであり、指示ではない」） */
  readonly digest: string;
  readonly newIds: readonly string[];
  readonly changedIds: readonly string[];
}

export interface SubmitFeedback extends FeedbackBase {
  readonly kind: 'submit';
}

export interface MoreFeedback extends FeedbackBase {
  readonly kind: 'more';
  readonly question: { readonly id: string; readonly title: string };
  readonly count: number;
  readonly prompt: string;
  readonly existingOptions: readonly { readonly id: string; readonly label: string; readonly description?: string }[];
}

export type Feedback = SubmitFeedback | MoreFeedback;

export type Inbox =
  | { readonly status: 'feedback'; readonly feedback: Feedback }
  | { readonly status: 'closed'; readonly closed: Closed }
  | { readonly status: 'none' };

/** 未処理の送信（古い順の先頭）。なければ、終了していれば closed、そうでなければ none */
export function checkInbox(sessions: SessionRepository, id: SessionId): Result<Inbox, SessionError> {
  const session = sessions.findById(id);
  if (session === undefined) return fail({ kind: 'not-found', session: id });
  const round = session.rounds.oldestPending();
  if (round === undefined) {
    return ok(session.closed ? { status: 'closed', closed: session.closed } : { status: 'none' });
  }
  const change = {
    round: round.n,
    newIds: round.newIds,
    changedIds: round.changedIds,
    previous: session.rounds.previousDoc(round.n),
  };
  const common = { doc: round.doc, survey: session.survey, raw: session.raw, change };
  const { answered, total, requiredMissing } = round.doc.progress;
  const base = {
    round: round.n,
    progress: { answered, total, requiredMissing },
    newIds: round.newIds,
    changedIds: round.changedIds,
  };
  if (round.kind === 'submit') {
    return ok({ status: 'feedback', feedback: { kind: 'submit', ...base, digest: buildDigest(common) } });
  }
  const found = compareQuestion(session.survey, round.question);
  invariant(found.ok, `「別の案を見たい」の質問（${round.question}）が、定義の compare の質問ではありません`);
  const q = found.value;
  const existingOptions = q.options.map((o) => ({
    id: o.id,
    label: o.label,
    ...(o.description ? { description: o.description } : {}),
  }));
  const question = { id: round.question, title: q.title };
  const digest = buildMoreDigest({ ...common, question, count: round.count, prompt: round.prompt, existingOptions });
  return ok({
    status: 'feedback',
    feedback: { kind: 'more', ...base, question, count: round.count, prompt: round.prompt, existingOptions, digest },
  });
}

/* ---------- status ---------- */

export interface SessionSummary {
  readonly session: string;
  readonly title: string;
  readonly closed: boolean;
  readonly round: number;
  readonly pendingRounds: readonly number[];
  readonly pendingMore: { readonly question: string; readonly count: number } | null;
  readonly answered: number;
  readonly total: number;
  readonly progress: AnswersDoc['progress'];
  readonly updatedAt: string | null;
}

export function summaryOf(session: Session): SessionSummary {
  const progress = buildAnswersDoc(session.survey, session.sheet).progress;
  return {
    session: session.id,
    title: session.survey.title,
    closed: session.closed !== null,
    round: session.round,
    pendingRounds: session.rounds.pending().map((r) => r.n),
    pendingMore: session.pendingMore,
    answered: progress.answered,
    total: progress.total,
    progress,
    updatedAt: session.sheet.updatedAt,
  };
}

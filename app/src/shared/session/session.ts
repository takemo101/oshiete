// Session（集約ルート）：AI モードの 1 つのアンケート。定義・回答シート・往復・終了を持つ（docs/design-principles.md の 11）。
// 不変：どの操作も、新しい `Session` を返す。失敗は `Result`（例外にしない）。何も書かない（保存は、ポートの `SessionRepository`）。
// 不変条件：質問 id は一意（`parseSurvey` を通した定義だけを持つ）・往復の番号は 1 から連続・未処理は古い順・
// 終了後は送信・返信を受けない・compare の案は 8 個まで・「別の案を見たい」の未処理は、同時に 1 つの質問だけ。
import { type AnswerSheet, type AnswersDoc, buildAnswersDoc, emptySheet } from '../answers';
import type { QuestionId, SurveyHash, SurveyId } from '../ids';
import { fail, ok, type Result } from '../result';
import { hashSurvey, parseSurvey, type Survey, type SurveyIssue } from '../survey';
import {
  type Appended,
  compareQuestion,
  currentRound,
  type DefinitionChange,
  type OptionsAdded,
  reviseDefinition,
  type SurveyJson,
} from './definition';
import type { SessionError } from './errors';
import { type MoreRound, type Round, Rounds, type SubmitRound } from './rounds';

export interface Closed {
  readonly by: 'ai' | 'customer';
  readonly at: string;
  readonly message: string;
}

/** AI からのメッセージ（Markdown。次の質問ではなく、相手に伝える文）。`apply` の `message` が、履歴に残る */
export interface AiMessage {
  /** 1 から増える番号（古いものが履歴から落ちても、戻らない） */
  readonly id: number;
  /** どの往復への返事か（処理した往復がなければ、いまある往復の数。送信前は 0） */
  readonly round: number;
  readonly at: string;
  readonly body: string;
}

/** AI の返信（`apply`）。`parseApplyInput` が作る */
export interface Reply extends DefinitionChange {
  /** 処理する往復の番号。未処理が 1 つ以下なら、省略できる */
  readonly round?: number;
  readonly declineMore?: string;
  /** Markdown のメッセージ。次の質問をしない返信にも使う（これだけでも有効。セッションは続く） */
  readonly message?: string;
  readonly close?: { readonly message: string };
}

export interface ApplyOutcome {
  /** 処理済みにした往復（なければ null：未処理がないときの、自発的な返信） */
  readonly round: number | null;
  readonly appended: Pick<Appended, 'round' | 'sections' | 'ids'> | null;
  readonly addedOptions: OptionsAdded['added'] | null;
  /** 「別の案」を断った理由（相手に見える） */
  readonly declined: string | null;
  /** 履歴に足したメッセージ */
  readonly message: AiMessage | null;
  readonly closed: boolean;
  readonly warnings: readonly SurveyIssue[];
}

/** 保存してあったものから、集約を組み直す材料。`survey` は `raw` を `parseSurvey` した結果、`rounds` は `Rounds.restore` の結果（アダプタが作る） */
export interface SessionParts {
  readonly raw: SurveyJson;
  /** 埋め込み前の定義（画像は相対パスのまま）。`hash` は、これから求める */
  readonly source: SurveyJson;
  readonly survey: Survey;
  readonly sheet: AnswerSheet;
  readonly rounds: Rounds;
  readonly closed: Closed | null;
  /** AI が作れなかったときの、相手向けの 1 文 */
  readonly notice: string | null;
  /** AI からのメッセージの履歴（古い順。最大 50） */
  readonly messages: readonly AiMessage[];
  readonly createdAt: string;
  /** あとで足す画像の、相対パスの基準（`open` したときの survey.json のあるディレクトリ） */
  readonly baseDir: string | null;
}

const CLOSE_MESSAGE_MAX = 1000;
const NOTICE_MAX = 500;
/** 履歴に残すメッセージの数 */
const MESSAGES_MAX = 50;

export class Session {
  readonly id: SurveyId;
  /** 画面に渡す定義（intent を含む。ローカルの画像は data URI に埋め込み済み） */
  readonly raw: SurveyJson;
  /** 埋め込み前の定義（画像は相対パスのまま）。顧客に見える内容のハッシュは、これから求める（オフラインの build と同じ値） */
  readonly source: SurveyJson;
  readonly survey: Survey;
  readonly sheet: AnswerSheet;
  readonly rounds: Rounds;
  readonly closed: Closed | null;
  readonly notice: string | null;
  readonly messages: readonly AiMessage[];
  readonly createdAt: string;
  readonly baseDir: string | null;
  private hashMemo: SurveyHash | undefined;

  private constructor(p: SessionParts) {
    this.id = p.survey.id;
    this.raw = p.raw;
    this.source = p.source;
    this.survey = p.survey;
    this.sheet = p.sheet;
    this.rounds = p.rounds;
    this.closed = p.closed;
    this.notice = p.notice;
    this.messages = p.messages;
    this.createdAt = p.createdAt;
    this.baseDir = p.baseDir;
  }

  /** 新しいセッション。定義が `parseSurvey` を通らなければ、その問題を返す。`source` を省くと、`raw`（画像の埋め込みがない定義）が、そのまま埋め込み前の定義 */
  static open(input: {
    raw: SurveyJson;
    source?: SurveyJson;
    baseDir: string | null;
    now: string;
  }): Result<Session, SurveyIssue> {
    const parsed = parseSurvey(input.raw);
    if (!parsed.ok) return parsed;
    return ok(
      new Session({
        raw: input.raw,
        source: input.source ?? input.raw,
        survey: parsed.value.survey,
        sheet: emptySheet(),
        rounds: Rounds.none,
        closed: null,
        notice: null,
        messages: [],
        createdAt: input.now,
        baseDir: input.baseDir,
      }),
    );
  }

  /** 保存してあったものから、組み直す（アダプタ用） */
  static restore(parts: SessionParts): Session {
    return new Session(parts);
  }

  private with(change: Partial<SessionParts>): Session {
    return new Session({
      raw: this.raw,
      source: this.source,
      survey: this.survey,
      sheet: this.sheet,
      rounds: this.rounds,
      closed: this.closed,
      notice: this.notice,
      messages: this.messages,
      createdAt: this.createdAt,
      baseDir: this.baseDir,
      ...change,
    });
  }

  /* ---------- 問い合わせ ---------- */

  /** 顧客に見える内容のハッシュ（画面と CLI で同じ値） */
  get hash(): SurveyHash {
    this.hashMemo ??= hashSurvey(this.source);
    return this.hashMemo;
  }

  /** 定義の、いまの round（AI が節を足すたびに増える） */
  get round(): number {
    return currentRound(this.survey);
  }

  /** 未処理の「AI に送る」があるか（画面は、AI の返事を待つ） */
  get waiting(): boolean {
    return this.rounds.pendingSubmits().length > 0;
  }

  /** 未処理の「AI に送る」のうち、いちばん古いものの番号 */
  get pendingRound(): number | null {
    return this.rounds.pendingSubmits()[0]?.n ?? null;
  }

  /** AI の返事を待っている「別の案を見たい」 */
  get pendingMore(): { readonly question: QuestionId; readonly count: number } | null {
    const r = this.rounds.pendingMore();
    return r === undefined ? null : { question: r.question, count: r.count };
  }

  private docOf(sheet: AnswerSheet, now: string): AnswersDoc {
    return buildAnswersDoc(this.survey, sheet, { hash: this.hash, now });
  }

  /* ---------- 操作 ---------- */

  /** 画面の自動保存：回答シートを差し替える（往復は作らない。終了後も、回答は直せる） */
  withSheet(sheet: AnswerSheet): Session {
    return this.with({ sheet });
  }

  /** 「AI に送る」。未処理の送信があれば、新しい往復を作らず、同じ往復を更新する */
  submit(sheet: AnswerSheet, now: string): Result<{ session: Session; round: SubmitRound }, SessionError> {
    if (this.closed) return fail({ kind: 'closed' });
    const { rounds, round } = this.rounds.submit(this.docOf(sheet, now), now);
    return ok({ session: this.with({ sheet, rounds }), round });
  }

  /** compare の「別の案を見たい」。同じ質問の未処理の依頼があれば、更新する（再送）。相手向けの notice は消える */
  requestMore(
    req: { readonly question: string; readonly count: number; readonly prompt: string },
    sheet: AnswerSheet,
    now: string,
  ): Result<{ session: Session; round: MoreRound }, SessionError> {
    if (this.closed) return fail({ kind: 'closed' });
    const found = compareQuestion(this.survey, req.question);
    if (!found.ok) return found;
    const question = found.value;
    if (!question.allowMore) return fail({ kind: 'more-not-allowed', question: req.question });
    const asked = this.rounds.more(
      { question: question.id, count: req.count, prompt: req.prompt },
      this.docOf(sheet, now),
      now,
    );
    if (!asked.ok) return asked;
    const { rounds, round } = asked.value;
    return ok({ session: this.with({ sheet, rounds, notice: null }), round });
  }

  /**
   * AI の返信：節を足す（append）・案を足す（addOptions）・「別の案」を断る（declineMore）・メッセージだけを返す（message）・終える（close）。
   * どれか 1 つ以上が要る。検査に通らなければ、何も変えずに、すべての問題を返す。
   */
  apply(reply: Reply, now: string): Result<{ session: Session; outcome: ApplyOutcome }, SessionError> {
    if (this.closed) return fail({ kind: 'closed' });
    if (
      reply.append === undefined &&
      reply.addOptions === undefined &&
      reply.declineMore === undefined &&
      reply.message === undefined &&
      reply.close === undefined
    ) {
      return fail({ kind: 'empty-reply' });
    }
    if (reply.declineMore !== undefined && reply.addOptions !== undefined) return fail({ kind: 'add-and-decline' });

    const target = this.targetOf(reply.round);
    if (!target.ok) return target;
    const round = target.value;
    if (round?.kind === 'more' && reply.addOptions === undefined && reply.declineMore === undefined) {
      return fail({ kind: 'more-needs-reply', round: round.n });
    }
    if (reply.declineMore !== undefined && round?.kind !== 'more') return fail({ kind: 'no-more-to-decline' });

    const revised = reviseDefinition(this, reply);
    if (!revised.ok) return revised;
    const { raw, source, survey, appended, addedOptions, warnings } = revised.value;

    const closed: Closed | null = reply.close
      ? { by: 'ai', at: now, message: reply.close.message.slice(0, CLOSE_MESSAGE_MAX) }
      : null;
    const declined = reply.declineMore?.slice(0, NOTICE_MAX) ?? null;
    const notice = declined ?? (addedOptions ? null : this.notice);
    const message: AiMessage | null =
      reply.message === undefined
        ? null
        : {
            id: (this.messages.at(-1)?.id ?? 0) + 1,
            round: round?.n ?? this.rounds.length,
            at: now,
            body: reply.message,
          };
    const session = this.with({
      raw,
      source,
      survey,
      rounds: round ? this.rounds.apply(round.n, now) : this.rounds,
      closed: closed ?? this.closed,
      notice,
      messages: message ? [...this.messages, message].slice(-MESSAGES_MAX) : this.messages,
    });
    return ok({
      session,
      outcome: {
        round: round?.n ?? null,
        appended,
        addedOptions,
        declined,
        message,
        closed: closed !== null,
        warnings,
      },
    });
  }

  /** どの往復を処理するか：番号があればそれ。なければ、未処理が 1 つのときだけ、それ（0 個なら、往復なし） */
  private targetOf(n: number | undefined): Result<Round | undefined, SessionError> {
    const pending = this.rounds.pending();
    const numbers = pending.map((r) => r.n);
    if (n !== undefined) {
      const found = pending.find((r) => r.n === n);
      return found ? ok(found) : fail({ kind: 'unknown-round', round: n, pending: numbers });
    }
    if (pending.length > 1) return fail({ kind: 'round-required', pending: numbers });
    return ok(pending[0]);
  }

  /** 終える。すでに終わっていれば、何もしない（先に終えた側が残る） */
  close(by: Closed['by'], message: string, now: string): Session {
    if (this.closed) return this;
    return this.with({ closed: { by, at: now, message: message.slice(0, CLOSE_MESSAGE_MAX) } });
  }
}

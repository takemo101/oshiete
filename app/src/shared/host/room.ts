// 共同回答（フェーズ 2）の部屋：型・上限・ポート `RoomPort`・本文の parse（境界）。
// 1 アンケートに、部屋は 1 つ。質問ごとの後勝ち（ロックしない）。契約は docs/design.md「共同回答（フェーズ 2）」。
import type { AnswerEntry } from '../answers';
import { parseQuestionId, type SurveyId } from '../ids';
import { isObject } from '../json';
import { fail, ok, type Result } from '../result';
import type { InputIssue } from '../session';
import type { HostError } from './errors';
import type { Pid } from './ids';

export const ROOM_LIMITS = {
  /** 1 回の `ops` の数 */
  opsMax: 50,
  /** 表示名の長さ（字） */
  nameMax: 20,
  /** 参加者が「いる」とみなす期間（最後の知らせから）。画面は、10 秒ごとに知らせる */
  presenceMs: 30_000,
  /** SSE の `: ping` の間隔 */
  pingMs: 20_000,
  /** 1 人（クッキーの `pid`）あたり、`ops` を送れる回数：`rateWindowMs` の間に `rateCalls` 回まで */
  rateCalls: 30,
  rateWindowMs: 10_000,
  /** 保存する「貢献者」の数 */
  contributorsMax: 50,
} as const;

/** 名前が空のときの表示名 */
export const ANONYMOUS_NAME = '匿名';

/** 部屋に入っている人。`name` は表示用（識別ではない） */
export interface Participant {
  readonly pid: Pid;
  readonly name: string;
}

/**
 * 1 つの質問への変更。`entry: null` は、その質問の回答を消す。
 * `entry` は、外から来た値（`unknown`）：部屋が、定義に合わせて検査し、合わないものは、その op だけ捨てる（`rejected`）。
 * `at`（クライアントの時刻）は、サーバーは使わない：時刻は、サーバーの時計で付ける（`at` の本文は `parseOpsBody` が読み捨てる）。
 */
export interface RoomOp {
  readonly qid: string;
  readonly entry: unknown;
}

/** 部屋にいる人（スナップショット・イベントに載る形）。`pid` は、先頭 8 文字（`rid` と同じ） */
export interface PresentParticipant {
  readonly pid: string;
  readonly name: string;
  readonly focus: string | null;
  readonly lastSeen: string;
}

/** 質問 1 つの、いまの回答と、書いた人（後勝ち） */
export interface RoomAnswer {
  readonly entry: AnswerEntry;
  readonly by: string;
  /** 書いた人の `pid`（先頭 8 文字）。自分の変更かどうかを、画面が見分ける */
  readonly byPid: string;
  readonly at: string;
  readonly rev: number;
}

export interface RoomSnapshot {
  readonly rev: number;
  readonly answers: Readonly<Record<string, RoomAnswer>>;
  readonly participants: readonly PresentParticipant[];
  /** 書いた人の名前（重複なし・新しい順）。管理画面の `contributors` */
  readonly contributors: readonly string[];
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly submittedBy: string | null;
}

export interface RoomChangeItem {
  readonly qid: string;
  /** null＝消した */
  readonly entry: AnswerEntry | null;
  readonly by: string;
  readonly byPid: string;
  readonly at: string;
}

export type RoomEvent =
  | { readonly kind: 'snapshot'; readonly snapshot: RoomSnapshot }
  | {
      readonly kind: 'change';
      readonly rev: number;
      readonly changes: readonly RoomChangeItem[];
      readonly participants: readonly PresentParticipant[];
    }
  | { readonly kind: 'presence'; readonly participants: readonly PresentParticipant[] }
  | {
      readonly kind: 'submitted';
      readonly rev: number;
      readonly by: string;
      readonly byPid: string;
      readonly submittedAt: string;
    }
  /** 参照のみ・閲覧禁止・削除になった：画面は、読み取り専用にする。ストリームは、これで終わる */
  | { readonly kind: 'closed'; readonly message: string };

export interface RoomRejection {
  readonly qid: string;
  readonly reason: string;
}

export interface RoomChange {
  /** 適用後の `rev`（1 つも適用しなければ、そのまま） */
  readonly rev: number;
  readonly applied: readonly string[];
  readonly rejected: readonly RoomRejection[];
}

export interface RoomStreamOptions {
  /** 再接続のときの `Last-Event-ID`（最後に受けた `rev`） */
  readonly lastEventId?: number;
  /** 接続した人の `pid`（先頭 8 文字）。`snapshot` の `you` に入る（クッキーは HttpOnly で、画面が読めない） */
  readonly you: string;
}

/**
 * 部屋（アプリが使う面）。実装：インメモリ（shared。Node・テスト）・Durable Object への中継（host/。Workers）。
 * `GET/PUT state` と同じく、アンケートの公開の状態（参照のみ・閲覧禁止）の検査は、呼ぶ側（Hono のアプリ）が先に済ませる。
 */
export interface RoomPort {
  snapshot(id: SurveyId): Promise<RoomSnapshot>;
  /**
   * 質問ごとの後勝ちで書く。1 つでも適用したら、`rev` が 1 つ進む。
   * `focus`（あれば）も、同時に更新する。短い間に呼びすぎると `throttled`。
   */
  apply(
    id: SurveyId,
    who: Participant,
    ops: readonly RoomOp[],
    focus?: string | null,
  ): Promise<Result<RoomChange, HostError>>;
  /** 「編集中」の更新と、参加者の生存の知らせ */
  focus(id: SurveyId, who: Participant, qid: string | null): Promise<void>;
  /** 提出の印を付ける（誰でも・何度でも） */
  submit(id: SurveyId, who: Participant): Promise<Result<RoomSnapshot, HostError>>;
  /** SSE の本体（`event:`・`id:`（rev）・`data:`・`: ping`）。呼び手が、そのまま応答の本文にする */
  events(id: SurveyId, opts: RoomStreamOptions): Promise<ReadableStream<Uint8Array>>;
  /** 管理者が、公開の状態・定義を変えた／アンケートを消した。部屋が、持っている定義を取り直す（参照のみ・閲覧禁止・削除なら、接続中の人に `closed` を送る） */
  surveyChanged(id: SurveyId): Promise<void>;
}

/** 同じプロセスの中で、イベントを配れる部屋（`RoomPort` の本体の実装が持つ） */
export interface RoomHub extends RoomPort {
  /**
   * 購読する。`initial` は、購読と同時に決まる（つなぎ目で、変更を落とさない）：
   * `lastEventId` より新しい変更があれば `change` 1 つ、なければ `snapshot`。参照のみなら、あとに `closed` が付く。
   */
  subscribe(
    id: SurveyId,
    listener: (event: RoomEvent) => void,
    resume: { readonly lastEventId?: number },
  ): Promise<{ readonly initial: readonly RoomEvent[]; unsubscribe(): void }>;
  /** 参照のみ・閲覧禁止・削除なら、その理由（画面に出す一言。なければ空）。公開中なら undefined */
  closedMessage(id: SurveyId): Promise<string | undefined>;
}

/* ---------- 境界：本文の parse ---------- */

const issue = (path: string, message: string): Result<never, InputIssue> => fail({ path, message });

/** 表示名：なければ・空白だけなら「匿名」。長さ・制御文字は、誤り */
export function parseParticipantName(raw: unknown): Result<string, InputIssue> {
  if (raw === undefined || raw === null) return ok(ANONYMOUS_NAME);
  if (typeof raw !== 'string') return issue('name', '文字列にしてください');
  const name = raw.trim();
  if (name === '') return ok(ANONYMOUS_NAME);
  if ([...name].length > ROOM_LIMITS.nameMax) return issue('name', `${ROOM_LIMITS.nameMax} 字までにしてください`);
  if (/[\p{Cc}\u2028\u2029]/u.test(name)) return issue('name', '制御文字は使えません');
  return ok(name);
}

/** `focus` の質問 id（形だけ。定義にあるかは、見ない：画面が、知らない id を無視する） */
function parseFocus(raw: unknown, path: string): Result<string | null, InputIssue> {
  if (raw === null) return ok(null);
  const qid = parseQuestionId(raw);
  return qid.ok ? ok(qid.value) : issue(path, qid.errors.join(' '));
}

function bodyOf(raw: unknown): Result<Readonly<Record<string, unknown>>, InputIssue> {
  return isObject(raw) ? ok(raw) : issue('', '本文が、JSON のオブジェクトではありません');
}

export interface OpsBody {
  readonly name: string;
  readonly ops: readonly RoomOp[];
  /** `undefined`＝変えない・`null`＝どれも編集していない */
  readonly focus: string | null | undefined;
}

/** `POST room/ops` の本文：`{name?, ops: RoomOp[]（50 まで）, focus?}`。`entry` の中身は、ここでは見ない（部屋が、定義に合わせて、op ごとに検査する） */
export function parseOpsBody(raw: unknown): Result<OpsBody, InputIssue> {
  const body = bodyOf(raw);
  if (!body.ok) return body;
  const name = parseParticipantName(body.value.name);
  if (!name.ok) return name;
  const list = body.value.ops;
  if (!Array.isArray(list)) return issue('ops', '配列にしてください');
  if (list.length > ROOM_LIMITS.opsMax) return issue('ops', `1 回に ${ROOM_LIMITS.opsMax} 個までです`);
  const ops: RoomOp[] = [];
  for (const [i, item] of list.entries()) {
    if (!isObject(item) || typeof item.qid !== 'string') return issue(`ops.${i}`, 'qid（文字列）が必要です');
    if (item.at !== undefined && typeof item.at !== 'string') return issue(`ops.${i}.at`, '文字列にしてください');
    ops.push({ qid: item.qid, entry: item.entry });
  }
  let focus: string | null | undefined;
  if (body.value.focus !== undefined) {
    const f = parseFocus(body.value.focus, 'focus');
    if (!f.ok) return f;
    focus = f.value;
  }
  return ok({ name: name.value, ops, focus });
}

/** `POST room/focus` の本文：`{name?, qid: string | null}` */
export function parseFocusBody(raw: unknown): Result<{ name: string; qid: string | null }, InputIssue> {
  const body = bodyOf(raw);
  if (!body.ok) return body;
  const name = parseParticipantName(body.value.name);
  if (!name.ok) return name;
  const qid = parseFocus(body.value.qid ?? null, 'qid');
  return qid.ok ? ok({ name: name.value, qid: qid.value }) : qid;
}

/** `POST submit`（共同回答）の本文：`{name?}`。本文がなくてもよい */
export function parseSubmitBody(raw: unknown): Result<string, InputIssue> {
  const body = bodyOf(raw);
  return body.ok ? parseParticipantName(body.value.name) : body;
}

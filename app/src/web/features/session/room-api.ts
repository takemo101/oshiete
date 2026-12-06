// 共同回答（ホスト型のフェーズ 2）：サーバー（`{api}/room…`）との通信。契約は docs/design.md の「共同回答（フェーズ 2）」。
// 受け取るものは、すべて、境界で parse して、型つきの値にする（`unknown` を内側に入れない）。読めない参加者・回答 1 件で、全体を捨てない。
import * as z from 'zod/mini';
import {
  type AnswerEntry,
  asSurveyHash,
  fail,
  ok,
  parseQuestionId,
  type QuestionId,
  type Result,
  type Survey,
  type SurveyHash,
} from '../../../shared';
import { parseDefinition } from '../../definition';
import { answerValue, pin } from '../../persistence/sheet-schema';
import { NO_SERVER_META, type ServerMeta, serverMeta } from './api';
import { type ApiFailure, createRequester, HOST_HEADERS, openEventStream, parseJson, summarize } from './http';

/** 参加者（`pid` は、先頭 8 文字） */
export interface RoomParticipant {
  readonly pid: string;
  /** 表示用の名前（なければ「匿名」） */
  readonly name: string;
  /** いま触っている質問（30 秒で消える） */
  readonly focus: QuestionId | null;
  readonly lastSeen: string;
}

/** サーバーが持つ、質問 1 つぶんの回答と、書いた人 */
export interface RoomItem {
  readonly qid: QuestionId;
  /** 回答ファイルの 1 件と同じ形。`null`＝その質問の回答を消した */
  readonly entry: AnswerEntry | null;
  readonly by: string;
  /** 書いた人（`pid` の先頭 8 文字） */
  readonly byPid: string;
  readonly at: string;
  /** この質問が、最後に変わったときの部屋の `rev` */
  readonly rev: number;
}

export interface RoomSnapshot {
  readonly rev: number;
  readonly items: readonly RoomItem[];
  readonly participants: readonly RoomParticipant[];
  readonly startedAt: string | null;
  readonly updatedAt: string | null;
  readonly submittedAt: string | null;
  readonly submittedBy: string | null;
  /** 自分の `pid`（先頭 8 文字）。Cookie は読めないので、サーバーが教える */
  readonly you: string | null;
}

export interface RoomChange {
  readonly rev: number;
  readonly items: readonly RoomItem[];
  readonly participants: readonly RoomParticipant[];
}

export interface RoomSubmitted {
  readonly by: string;
  readonly byPid: string;
  readonly submittedAt: string | null;
}

/** `GET room`：定義・部屋の状態・公開の状態 */
export interface RoomView {
  readonly survey: Survey;
  readonly hash: SurveyHash | null;
  readonly room: RoomSnapshot;
  readonly meta: ServerMeta;
}

/** 送る変更：質問の回答を、これにする（`null`＝消す） */
export interface RoomOp {
  readonly qid: QuestionId;
  readonly entry: AnswerEntry | null;
}

export interface OpsRequest {
  readonly name: string;
  readonly ops: readonly RoomOp[];
  /** いま触っている質問（「編集中」の表示） */
  readonly focus: QuestionId | null;
}

export interface OpsAck {
  /** 変更を受けたあとの、部屋の `rev` */
  readonly rev: number;
  /** サーバーが、もう、これ以上は扱わない質問（受け取った・定義にない・型が合わない） */
  readonly settled: readonly QuestionId[];
}

export interface RoomEvents {
  onOpen(): void;
  onTrouble(): void;
  /** 接続の最初（と、差分を補えない再接続）：部屋の全体 */
  onSnapshot(snapshot: RoomSnapshot): void;
  onChange(change: RoomChange): void;
  onPresence(participants: readonly RoomParticipant[]): void;
  onSubmitted(submitted: RoomSubmitted): void;
  onClosed(message: string): void;
  /** イベントの中身を読めなかった */
  onUnreadable(detail: string): void;
}

export interface RoomApi {
  fetchRoom(): Promise<Result<RoomView, ApiFailure>>;
  postOps(request: OpsRequest, keepalive?: boolean): Promise<Result<OpsAck, ApiFailure>>;
  postFocus(name: string, qid: QuestionId | null): Promise<Result<true, ApiFailure>>;
  /** 「完了」：部屋の回答に、提出の印を付ける（誰でも・何度でも、締め切りまで） */
  submit(name: string): Promise<Result<true, ApiFailure>>;
  /** SSE につなぐ。切れたら、つなぎ直す */
  connect(events: RoomEvents): { close(): void };
}

const questionId = z.pipe(
  z.string(),
  z.transform((raw, ctx) => {
    const parsed = parseQuestionId(raw);
    if (parsed.ok) return parsed.value;
    ctx.issues.push({ code: 'custom', message: String(parsed.errors), input: raw });
    return z.NEVER;
  }),
);

const entryPin = z.extend(pin, { where: z.catch(z.string(), '') });

const answerEntry = z.object({
  id: z.string(),
  section: z.optional(z.string()),
  type: z.string(),
  question: z.catch(z.string(), ''),
  status: z.catch(z.enum(['answered', 'partial', 'unknown', 'declined', 'unanswered', 'skipped']), 'unanswered'),
  value: z.catch(z.optional(answerValue), undefined),
  text: z.catch(z.optional(z.string()), undefined),
  invalid: z.catch(z.optional(z.string()), undefined),
  other: z.catch(z.optional(z.string()), undefined),
  comment: z.catch(z.optional(z.string()), undefined),
  notes: z.catch(z.optional(z.record(z.string(), z.string())), undefined),
  pins: z.catch(
    z.optional(
      z.pipe(
        z.array(z.unknown()),
        z.transform((items) =>
          items.flatMap((item) => {
            const parsed = entryPin.safeParse(item);
            return parsed.success ? [parsed.data] : [];
          }),
        ),
      ),
    ),
    undefined,
  ),
});

/** 配列の 1 件が読めなくても、その 1 件だけを落とす */
const lenient = <T extends z.ZodMiniType>(item: T) =>
  z.pipe(
    z.array(z.unknown()),
    z.transform((raw) =>
      raw.flatMap((one): z.output<T>[] => {
        const parsed = item.safeParse(one);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
  );

const participant = z.object({
  pid: z.string(),
  name: z.catch(z.string(), '匿名'),
  focus: z.catch(z.nullable(questionId), null),
  lastSeen: z.catch(z.string(), ''),
});
const participants = z.catch(lenient(participant), []);

const rev = z.catch(z.number(), 0);
const author = { by: z.catch(z.string(), ''), byPid: z.catch(z.string(), ''), at: z.catch(z.string(), '') };

const changeItem = z.object({ qid: questionId, entry: z.nullable(answerEntry), ...author });
const answerItem = z.object({ entry: answerEntry, ...author, rev });

const snapshot = z.pipe(
  z.object({
    rev,
    answers: z.catch(z.record(z.string(), z.unknown()), {}),
    participants,
    startedAt: z.catch(z.nullable(z.string()), null),
    updatedAt: z.catch(z.nullable(z.string()), null),
    submittedAt: z.catch(z.nullable(z.string()), null),
    submittedBy: z.catch(z.nullable(z.string()), null),
    you: z.catch(z.nullable(z.string()), null),
  }),
  z.transform(({ answers, ...rest }): RoomSnapshot => {
    const items: RoomItem[] = [];
    for (const [id, raw] of Object.entries(answers)) {
      const qid = parseQuestionId(id);
      const parsed = answerItem.safeParse(raw);
      if (qid.ok && parsed.success) items.push({ qid: qid.value, ...parsed.data });
    }
    return { ...rest, items };
  }),
);

const changeEvent = z.pipe(
  z.object({ rev, changes: z.catch(lenient(changeItem), []), participants }),
  z.transform(
    ({ rev: at, changes, participants: people }): RoomChange => ({
      rev: at,
      items: changes.map((c) => ({ ...c, rev: at })),
      participants: people,
    }),
  ),
);
const presenceEvent = z.object({ participants });
const submittedEvent = z.object({
  by: z.catch(z.string(), ''),
  byPid: z.catch(z.string(), ''),
  submittedAt: z.catch(z.nullable(z.string()), null),
});
const closedEvent = z.object({ message: z.catch(z.string(), '') });

const roomResponse = z.object({
  survey: z.unknown(),
  hash: z.optional(z.string()),
  room: snapshot,
  you: z.catch(z.nullable(z.string()), null),
  meta: z.catch(serverMeta, NO_SERVER_META),
});

const opsResponse = z.object({
  rev,
  applied: z.catch(lenient(questionId), []),
  rejected: z.catch(lenient(z.object({ qid: questionId })), []),
});

export function createHttpRoomApi(api: string): RoomApi {
  const base = api.replace(/\/$/, '');
  const request = createRequester(base);

  const post = (path: string, body: unknown, keepalive = false) =>
    request(path, { method: 'POST', headers: HOST_HEADERS, body: JSON.stringify(body), keepalive });

  /** SSE の `data` を、スキーマで読む。読めなければ、`onUnreadable` */
  function listener<T extends z.ZodMiniType>(
    name: string,
    schema: T,
    events: RoomEvents,
    handle: (value: z.output<T>) => void,
  ): (data: string) => void {
    return (data) => {
      const json = parseJson(data);
      const parsed = json.ok ? schema.safeParse(json.value) : null;
      if (parsed?.success) handle(parsed.data);
      else events.onUnreadable(`${name} イベントの形が違います`);
    };
  }

  return {
    async fetchRoom() {
      const got = await request('/room', { headers: { accept: 'application/json' }, cache: 'no-store' });
      if (!got.ok) return got;
      const json = parseJson(got.value);
      if (!json.ok) return json;
      const parsed = roomResponse.safeParse(json.value);
      if (!parsed.success) return fail({ kind: 'unreadable', detail: summarize(parsed.error.issues) });
      const survey = parseDefinition(parsed.data.survey);
      if (!survey.ok) return fail({ kind: 'unreadable', detail: summarize(survey.errors) });
      const { you, room, hash, meta } = parsed.data;
      return ok({
        survey: survey.value.survey,
        hash: hash ? asSurveyHash(hash) : null,
        room: { ...room, you: room.you ?? you },
        meta,
      });
    },
    async postOps(body, keepalive) {
      const sent = await post('/room/ops', body, keepalive);
      if (!sent.ok) return sent;
      const json = parseJson(sent.value);
      if (!json.ok) return json;
      const parsed = opsResponse.safeParse(json.value);
      if (!parsed.success) return fail({ kind: 'unreadable', detail: summarize(parsed.error.issues) });
      return ok({ rev: parsed.data.rev, settled: [...parsed.data.applied, ...parsed.data.rejected.map((r) => r.qid)] });
    },
    async postFocus(name, qid) {
      const sent = await post('/room/focus', { name, qid });
      return sent.ok ? ok(true) : sent;
    },
    async submit(name) {
      const sent = await post('/submit', { name });
      return sent.ok ? ok(true) : sent;
    },
    connect(events) {
      return openEventStream(`${base}/room/events`, {
        onOpen: events.onOpen,
        onTrouble: events.onTrouble,
        listeners: {
          snapshot: listener('snapshot', snapshot, events, events.onSnapshot),
          change: listener('change', changeEvent, events, events.onChange),
          presence: listener('presence', presenceEvent, events, (e) => events.onPresence(e.participants)),
          submitted: listener('submitted', submittedEvent, events, events.onSubmitted),
          closed: listener('closed', closedEvent, events, (e) => events.onClosed(e.message)),
        },
      });
    },
  };
}

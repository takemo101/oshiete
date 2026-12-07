// AI モード：サーバー（`{api}/…`）との通信。fetch・EventSource の Fault（つながらない・切れる）は、ここで受け止めて、Result・コールバックにする。
// 応答は、境界で parse して、型つきの値にする（定義は parseDefinition＝shared の parseSurvey と元の JSON の記録、回答は sheetSchema）。
import * as z from 'zod/mini';
import {
  type AnswerSheet,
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
import { sheetSchema } from '../../persistence/sheet-schema';
import {
  type ApiFailure,
  createRequester,
  HOST_HEADERS,
  JSON_HEADERS,
  openEventStream,
  parseJson,
  summarize,
} from './http';

/** ホスト型の、共有のしかた。`distribute`＝おのおのが匿名で回答する・`collaborate`＝1 つの回答を全員で編集する */
export type Share = 'distribute' | 'collaborate';

/** 回答者：招待された人（記名。回答は、その名前に結びつく）か、匿名か */
export type Respondent = { readonly kind: 'invite'; readonly name: string } | { readonly kind: 'anonymous' };

/** サーバー（`#oshiete-live`）：AI モードと、ホスト型 */
export type LiveEndpoint =
  | {
      readonly mode: 'ai';
      readonly session: string;
      /** `/api/s/<session>`（末尾の / なし） */
      readonly api: string;
    }
  | {
      readonly mode: 'host';
      readonly session: string;
      readonly api: string;
      readonly share: Share;
      /** 締め切り（ISO 8601）。なければ null */
      readonly deadline: string | null;
      readonly respondent: Respondent;
    };

/** ホスト型のときだけ持つ、サーバーの状態（`meta`） */
export interface ServerHostMeta {
  /** 締め切り（ISO 8601）。なければ null */
  readonly deadline: string | null;
  /** 提出済み（締め切りまでは、直して、出し直せる） */
  readonly submitted: boolean;
  readonly submittedAt: string | null;
  /** 締め切りを過ぎて、受け付けが終わった（管理者の一言はない） */
  readonly expired: boolean;
}

/** AI からのメッセージ（Markdown）。`message` だけの返事も、これで届く */
export interface AiMessage {
  readonly id: string;
  /** どの往復（round）の返事か */
  readonly round: number;
  /** ISO 8601 */
  readonly at: string;
  readonly body: string;
}

export interface PendingMore {
  readonly question: QuestionId;
  readonly count: number;
}

/** サーバーが持つ、往復の状態 */
export interface ServerMeta {
  readonly closed: boolean;
  readonly closeMessage: string;
  /** 定義の往復（AI が節を足すたびに増える。最初は 1） */
  readonly round: number;
  /** 「AI に送る」を押して、AI の返事を待っている */
  readonly waiting: boolean;
  readonly pendingMore: PendingMore | null;
  /** AI が「別の案」を作れなかったときの、相手向けの 1 文 */
  readonly notice: string | null;
  /** AI からのメッセージの履歴（新しい順） */
  readonly messages: readonly AiMessage[];
  /** ホスト型のときだけ（AI モードは null） */
  readonly host: ServerHostMeta | null;
}

export interface ServerSnapshot {
  readonly survey: Survey;
  readonly hash: SurveyHash | null;
  readonly sheet: AnswerSheet;
  readonly meta: ServerMeta;
}

/** SSE `survey`：AI が、新しい質問を足した */
export interface SurveyUpdate {
  readonly survey: Survey;
  readonly hash: SurveyHash | null;
  readonly meta: ServerMeta | null;
}

export type { ApiFailure };

/** サーバーへ送る、回答の状態 */
export interface SheetBody {
  readonly answers: AnswerSheet['answers'];
  readonly respondent: string;
  readonly startedAt: string | null;
  readonly finished: boolean;
}

export interface MoreRequest {
  readonly question: QuestionId;
  readonly count: number;
  readonly prompt: string;
  readonly state: SheetBody;
}

export interface LiveEvents {
  /** 接続できた（切れたあとの再接続を含む） */
  onOpen(): void;
  /** 切れた・つながらない */
  onTrouble(): void;
  onSurvey(update: SurveyUpdate): void;
  /** `survey` の中身を、定義として読めなかった */
  onUnreadable(detail: string): void;
  onClosed(message: string): void;
}

export interface SessionApi {
  fetchState(): Promise<Result<ServerSnapshot, ApiFailure>>;
  putState(body: SheetBody, keepalive?: boolean): Promise<Result<true, ApiFailure>>;
  submit(body: SheetBody): Promise<Result<true, ApiFailure>>;
  requestMore(request: MoreRequest): Promise<Result<true, ApiFailure>>;
  /** SSE につなぐ。切れたら、自分で、つなぎ直す */
  connect(events: LiveEvents): { close(): void };
}

/** 質問 ID（境界で検査する。サーバーの応答の質問 id は、ここで読む） */
export const questionId = z.pipe(
  z.string(),
  z.transform((raw, ctx) => {
    const parsed = parseQuestionId(raw);
    if (parsed.ok) return parsed.value;
    ctx.issues.push({ code: 'custom', message: String(parsed.errors), input: raw });
    return z.NEVER;
  }),
);

const rawMeta = z.object({
  closed: z.catch(z.boolean(), false),
  closeMessage: z.catch(z.string(), ''),
  round: z.catch(z.number(), 1),
  waiting: z.catch(z.boolean(), false),
  pendingMore: z.catch(z.nullable(z.object({ question: questionId, count: z.number() })), null),
  notice: z.catch(z.nullable(z.string()), null),
  messages: z.catch(
    z.array(
      z.object({
        id: z.pipe(
          z.union([z.string(), z.number()]),
          z.transform((v) => String(v)),
        ),
        round: z.catch(z.number(), 1),
        at: z.catch(z.string(), ''),
        body: z.string(),
      }),
    ),
    [],
  ),
  mode: z.catch(z.string(), 'ai'),
  deadline: z.catch(z.nullable(z.string()), null),
  submitted: z.catch(z.boolean(), false),
  submittedAt: z.catch(z.nullable(z.string()), null),
  expired: z.catch(z.boolean(), false),
});

/** 平らな応答を、AI の往復（そのまま）と、ホスト型の状態（`host`）に分ける */
const meta = z.pipe(
  rawMeta,
  z.transform(
    ({ mode, deadline, submitted, submittedAt, expired, ...rest }): ServerMeta => ({
      ...rest,
      host: mode === 'host' ? { deadline, submitted, submittedAt, expired } : null,
    }),
  ),
);

const NO_META = meta.parse({});

const stateResponse = z.object({
  survey: z.unknown(),
  hash: z.optional(z.string()),
  state: z.catch(sheetSchema, () => sheetSchema.parse({})),
  meta: z.catch(meta, NO_META),
});

const surveyEvent = z.object({
  survey: z.unknown(),
  hash: z.optional(z.string()),
  meta: z.optional(meta),
});

const closedEvent = z.object({ message: z.catch(z.string(), '') });

/** `GET state` と、SSE `survey` の `meta`（平らな応答）。共同回答の `GET room` も、同じ形の `meta` を持つ */
export { meta as serverMeta, NO_META as NO_SERVER_META };

export function createHttpSessionApi(endpoint: LiveEndpoint): SessionApi {
  const base = endpoint.api.replace(/\/$/, '');

  const request = createRequester(base);

  const post = async (
    path: string,
    method: 'PUT' | 'POST',
    body: unknown,
    keepalive = false,
  ): Promise<Result<true, ApiFailure>> => {
    const sent = await request(path, {
      method,
      headers: endpoint.mode === 'host' ? HOST_HEADERS : JSON_HEADERS,
      body: JSON.stringify(body),
      keepalive,
    });
    return sent.ok ? ok(true) : sent;
  };

  /** 定義を、境界で、検査する */
  const toSurvey = (raw: unknown): Result<Survey, ApiFailure> => {
    const parsed = parseDefinition(raw);
    return parsed.ok ? ok(parsed.value.survey) : fail({ kind: 'unreadable', detail: summarize(parsed.errors) });
  };

  return {
    async fetchState() {
      const got = await request('/state', { headers: { accept: 'application/json' }, cache: 'no-store' });
      if (!got.ok) return got;
      const json = parseJson(got.value);
      if (!json.ok) return json;
      const parsed = stateResponse.safeParse(json.value);
      if (!parsed.success) return fail({ kind: 'unreadable', detail: summarize(parsed.error.issues) });
      const survey = toSurvey(parsed.data.survey);
      if (!survey.ok) return survey;
      return ok({
        survey: survey.value,
        hash: parsed.data.hash ? asSurveyHash(parsed.data.hash) : null,
        sheet: parsed.data.state,
        meta: parsed.data.meta,
      });
    },
    putState: (body, keepalive) => post('/state', 'PUT', body, keepalive),
    submit: (body) => post('/submit', 'POST', body),
    requestMore: (req) => post('/more', 'POST', req),
    connect(events) {
      // ホスト型は、サーバーからの push（SSE）を持たない：状態は、`GET state` と、書き込みの応答で知る
      if (endpoint.mode === 'host') return { close() {} };
      return openEventStream(`${base}/events`, {
        onOpen: events.onOpen,
        onTrouble: events.onTrouble,
        listeners: {
          survey(data) {
            const json = parseJson(data);
            const parsed = json.ok ? surveyEvent.safeParse(json.value) : null;
            if (!parsed?.success) return events.onUnreadable('survey イベントの形が違います');
            const survey = toSurvey(parsed.data.survey);
            if (!survey.ok)
              return events.onUnreadable(
                survey.errors.map((e) => (e.kind === 'unreadable' ? e.detail : e.kind)).join(' / '),
              );
            const hash = parsed.data.hash;
            events.onSurvey({
              survey: survey.value,
              hash: hash ? asSurveyHash(hash) : null,
              meta: parsed.data.meta ?? null,
            });
          },
          closed(data) {
            const json = parseJson(data);
            const parsed = json.ok ? closedEvent.safeParse(json.value) : null;
            events.onClosed(parsed?.success ? parsed.data.message : '');
          },
        },
      });
    },
  };
}

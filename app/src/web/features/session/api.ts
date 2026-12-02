// AI モード：サーバー（`{api}/…`）との通信。fetch・EventSource の Fault（つながらない・切れる）は、ここで受け止めて、Result・コールバックにする。
// 応答は、境界で parse して、型つきの値にする（定義は shared の parseSurvey、回答は sheetSchema）。
import * as z from 'zod/mini';
import {
  type AnswerSheet,
  asSurveyHash,
  fail,
  ok,
  parseQuestionId,
  parseSurvey,
  type QuestionId,
  type Result,
  type Survey,
  type SurveyHash,
} from '../../../shared';
import { sheetSchema } from '../../persistence/sheet-schema';

export interface LiveEndpoint {
  readonly session: string;
  /** `/api/s/<session>`（末尾の / なし） */
  readonly api: string;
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

export type ApiFailure =
  | { readonly kind: 'network' }
  | { readonly kind: 'http'; readonly status: number }
  | { readonly kind: 'unreadable'; readonly detail: string };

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

const questionId = z.pipe(
  z.string(),
  z.transform((raw, ctx) => {
    const parsed = parseQuestionId(raw);
    if (parsed.ok) return parsed.value;
    ctx.issues.push({ code: 'custom', message: String(parsed.errors), input: raw });
    return z.NEVER;
  }),
);

const meta = z.object({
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
});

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

const JSON_HEADERS = { 'content-type': 'application/json' } as const;
const RECONNECT_MS = 3000;
const EVENT_SOURCE_CLOSED = 2;

function parseJson(text: string): Result<unknown, ApiFailure> {
  try {
    return ok(JSON.parse(text));
  } catch (fault) {
    return fail({ kind: 'unreadable', detail: fault instanceof Error ? fault.message : String(fault) });
  }
}

const summarize = (issues: readonly { readonly message: string }[]): string => issues.map((i) => i.message).join(' / ');

export function createHttpSessionApi(endpoint: LiveEndpoint): SessionApi {
  const base = endpoint.api.replace(/\/$/, '');

  async function request(path: string, init: RequestInit): Promise<Result<string, ApiFailure>> {
    let response: Response;
    try {
      response = await fetch(base + path, init);
    } catch (fault) {
      console.warn('oshiete: サーバーにつながりません', fault);
      return fail({ kind: 'network' });
    }
    if (!response.ok) return fail({ kind: 'http', status: response.status });
    try {
      return ok(await response.text());
    } catch (fault) {
      console.warn('oshiete: サーバーの応答を読めません', fault);
      return fail({ kind: 'network' });
    }
  }

  const post = async (
    path: string,
    method: 'PUT' | 'POST',
    body: unknown,
    keepalive = false,
  ): Promise<Result<true, ApiFailure>> => {
    const sent = await request(path, { method, headers: JSON_HEADERS, body: JSON.stringify(body), keepalive });
    return sent.ok ? ok(true) : sent;
  };

  /** 定義を、境界で、検査する */
  const toSurvey = (raw: unknown): Result<Survey, ApiFailure> => {
    const parsed = parseSurvey(raw);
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
      if (typeof EventSource === 'undefined') return { close() {} };
      let source: EventSource | null = null;
      let reconnecting = false;
      let stopped = false;
      const open = () => {
        const es = new EventSource(`${base}/events`);
        source = es;
        es.onopen = () => {
          reconnecting = false;
          events.onOpen();
        };
        es.onerror = () => {
          events.onTrouble();
          if (es.readyState === EVENT_SOURCE_CLOSED && !reconnecting && !stopped) {
            reconnecting = true;
            setTimeout(() => {
              es.close();
              if (!stopped) open();
            }, RECONNECT_MS);
          }
        };
        es.addEventListener('survey', (ev) => {
          const json = parseJson(ev.data);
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
        });
        es.addEventListener('closed', (ev) => {
          const json = parseJson(ev.data);
          const parsed = json.ok ? closedEvent.safeParse(json.value) : null;
          events.onClosed(parsed?.success ? parsed.data.message : '');
        });
      };
      open();
      return {
        close() {
          stopped = true;
          source?.close();
        },
      };
    },
  };
}

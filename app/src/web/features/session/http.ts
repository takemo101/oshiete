// サーバー（`{api}/…`）との通信の、共通の部品：fetch・EventSource の Fault（つながらない・切れる）を、ここで受け止めて、Result・コールバックにする。
// AI モード・ホスト型（配布）の `api.ts` と、共同回答の `room-api.ts` が使う。
import { fail, ok, type Result } from '../../../shared';

export type ApiFailure =
  | { readonly kind: 'network' }
  | { readonly kind: 'http'; readonly status: number }
  | { readonly kind: 'unreadable'; readonly detail: string };

export const JSON_HEADERS = { 'content-type': 'application/json' } as const;
/** ホスト型のサーバーは、`/api/` の書き込みに、このヘッダーを求める（CSRF 対策） */
export const HOST_HEADERS = { ...JSON_HEADERS, 'x-requested-with': 'oshiete' } as const;

const RECONNECT_MS = 3000;
const EVENT_SOURCE_CLOSED = 2;

export function parseJson(text: string): Result<unknown, ApiFailure> {
  try {
    return ok(JSON.parse(text));
  } catch (fault) {
    return fail({ kind: 'unreadable', detail: fault instanceof Error ? fault.message : String(fault) });
  }
}

export const summarize = (issues: readonly { readonly message: string }[]): string =>
  issues.map((i) => i.message).join(' / ');

/** `base + path` へ要求して、本文（文字）を返す。つながらない・読めないときは `network`、成功でない状態は `http` */
export function createRequester(
  base: string,
): (path: string, init: RequestInit) => Promise<Result<string, ApiFailure>> {
  return async (path, init) => {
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
  };
}

export interface EventStreamHandlers {
  /** 接続できた（切れたあとの再接続を含む） */
  onOpen(): void;
  /** 切れた・つながらない */
  onTrouble(): void;
  /** イベント名 → その `data`（文字） */
  readonly listeners: Readonly<Record<string, (data: string) => void>>;
}

/**
 * SSE につなぐ。切れたら、ブラウザが、自分で、つなぎ直す（`Last-Event-ID` も、ブラウザが付ける）。
 * ブラウザが諦めたとき（応答が 200 でない）は、一定の時間のあとに、つなぎ直す。
 */
export function openEventStream(url: string, handlers: EventStreamHandlers): { close(): void } {
  if (typeof EventSource === 'undefined') return { close() {} };
  let source: EventSource | null = null;
  let reconnecting = false;
  let stopped = false;
  const open = () => {
    const es = new EventSource(url);
    source = es;
    es.onopen = () => {
      reconnecting = false;
      handlers.onOpen();
    };
    es.onerror = () => {
      handlers.onTrouble();
      if (es.readyState === EVENT_SOURCE_CLOSED && !reconnecting && !stopped) {
        reconnecting = true;
        setTimeout(() => {
          es.close();
          if (!stopped) open();
        }, RECONNECT_MS);
      }
    };
    for (const [name, listener] of Object.entries(handlers.listeners))
      es.addEventListener(name, (ev) => {
        if (ev instanceof MessageEvent) listener(String(ev.data));
      });
  };
  open();
  return {
    close() {
      stopped = true;
      source?.close();
    },
  };
}

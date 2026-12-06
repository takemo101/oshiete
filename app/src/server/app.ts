// AI モードの HTTP（Hono）。薄く：本文を受ける → ユースケース → 応答。規則は `Session`（shared/session）が持つ。
// 待ち受け（127.0.0.1・ポート）は serve.ts。ここは、要求を受けて応答を返すだけなので、`app.request()` で、ポートを開かずに試せる。
//
//   GET  /s/:session                  単体 HTML（__LIVE_JSON__ 付き）
//   GET  /api/s/:session/state        { survey, hash, state, meta }
//   PUT  /api/s/:session/state        自動保存
//   POST /api/s/:session/submit       「AI に送る」
//   POST /api/s/:session/more         compare の「別の案を見たい」
//   POST /api/s/:session/close        画面の「終了」
//   GET  /api/s/:session/events       SSE（survey / closed / ping）
//   POST /api/s/:session/notify       CLI（apply）からの知らせ。SSE を流す（合言葉のヘッダで認証）
//   GET  /vendor/mermaid.min.js       mermaid
//
// 守り：Host が 127.0.0.1:<port> / localhost:<port> 以外は 403。PUT・POST の Origin が付いていて、自分でなければ 403。
// 合言葉（起動ごとに作る）：URL の ?t= → Cookie（HttpOnly・SameSite=Strict）に移して、?t= 無しの URL へ 302。API は、Cookie（または、CLI 用のヘッダ）が必須。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import {
  autosave,
  type Clock,
  closeByCustomer,
  describeError,
  invariant,
  NotifyBody,
  parseCloseBody,
  parseSurveyId,
  renderHtml,
  requestMore,
  type SessionDeps,
  type SessionError,
  type SessionId,
  type SessionLock,
  type SessionRepository,
  type StateResponse,
  submitAnswers,
  surveyPayload,
} from '../shared';
import { errnoOf, fileStamp } from './files';
import { loadTemplate } from './html';
import { type ScreenHub, ScreenPublisher } from './hub';
import { installJapaneseZodMessages } from './zod-ja';

/** リクエストの本文の上限 */
export const BODY_LIMIT = 5 * 1024 * 1024;
export const SSE_PING_MS = 15_000;
/** 同時に受ける SSE の数（画面のタブ） */
const MAX_EVENTS = 50;

export interface AppOptions {
  readonly sessions: SessionRepository;
  readonly lock: SessionLock;
  readonly clock: Clock;
  readonly hub: ScreenHub;
  /** 合言葉。画面を開く URL の `?t=` か、Cookie・`x-oshiete-token` で、受ける */
  readonly token: string;
  /** 待ち受けているポート。Host・Origin の検査と、Cookie の名前に使う */
  readonly port: number;
  /** 画面（app.html）と mermaid.min.js の置き場 */
  readonly publicDir: string;
  readonly pingMs?: number;
  readonly bodyLimit?: number;
}

/** 失敗の状態コード */
function httpStatusOf(e: SessionError): 400 | 404 | 409 {
  switch (e.kind) {
    case 'not-found':
      return 404;
    case 'closed':
    case 'more-pending':
      return 409;
    default:
      return 400;
  }
}

class HttpError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 405 | 413,
    message: string,
  ) {
    super(message);
  }
}

const sha256 = (s: string): Buffer => crypto.createHash('sha256').update(s).digest();

export function createApp(opts: AppOptions): Hono {
  installJapaneseZodMessages();
  const { sessions, lock, clock, hub, token, port, publicDir } = opts;
  const publisher = new ScreenPublisher(sessions, hub);
  const deps: SessionDeps = { sessions, lock, clock, notifier: publisher };
  const pingMs = opts.pingMs ?? SSE_PING_MS;
  const bodyLimit = opts.bodyLimit ?? BODY_LIMIT;

  // Cookie は、ポートを区別しない（同じホストの別ポートのサーバーと、共有される）ので、名前にポートを入れる
  const cookieName = `oshiete_t_${port}`;
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  const tokenHash = sha256(token);
  const sameToken = (v: string | undefined | null): boolean =>
    typeof v === 'string' && crypto.timingSafeEqual(sha256(v), tokenHash);

  const cookieOf = (c: Context): string | undefined => {
    for (const part of (c.req.header('cookie') ?? '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === cookieName) return part.slice(i + 1).trim();
    }
    return undefined;
  };
  const authed = (c: Context): boolean => sameToken(cookieOf(c)) || sameToken(c.req.header('x-oshiete-token'));

  /** 画面の雛形：ファイルが変わるまで、読み直さない */
  const template = (() => {
    const file = path.join(publicDir, 'app.html');
    let memo: { key: string; text: string } | undefined;
    return (): string => {
      const stamp = fileStamp(file);
      invariant(stamp !== undefined, `${file} がありません`);
      if (memo?.key !== stamp.key) memo = { key: stamp.key, text: loadTemplate(publicDir) };
      return memo.text;
    };
  })();

  const fail = (c: Context, errors: readonly SessionError[]): Response => {
    const [first] = errors;
    invariant(first !== undefined, '失敗には、理由が 1 つ以上あります');
    const messages = errors.flatMap(describeError);
    return c.json({ ok: false, error: messages.join('\n'), errors: messages }, httpStatusOf(first));
  };

  const noSession = (c: Context): Response => c.json({ ok: false, error: 'セッションがありません' }, 404);

  /** セッション名（URL のパス）を検査する。不正な名前は、パスの組み立てに使わない */
  const sessionIdOf = (c: Context): SessionId | undefined => {
    let name: string;
    try {
      name = decodeURIComponent(c.req.param('session') ?? '');
    } catch {
      return undefined;
    }
    const id = parseSurveyId(name);
    return id.ok ? id.value : undefined;
  };

  /** 本文を、上限を数えながら読んで、JSON にする。空の本文は、`required` でなければ `{}` */
  async function readJsonBody(c: Context, required = true): Promise<unknown> {
    const declared = Number(c.req.header('content-length'));
    if (Number.isFinite(declared) && declared > bodyLimit) throw new HttpError(413, '本文が大きすぎます（5MB まで）');
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = c.req.raw.body?.getReader();
    for (;;) {
      const next = await reader?.read();
      if (next === undefined || next.done) break;
      size += next.value.length;
      if (size > bodyLimit) {
        void reader?.cancel();
        throw new HttpError(413, '本文が大きすぎます（5MB まで）');
      }
      chunks.push(next.value);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    if (!text.trim()) {
      if (required) throw new HttpError(400, '本文（JSON）が必要です');
      return {};
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new HttpError(400, '本文が、JSON として読めません');
    }
  }

  const app = new Hono();

  // どの応答にも付ける。Host・Origin の検査
  app.use('*', async (c, next) => {
    c.header('cache-control', 'no-store');
    c.header('x-content-type-options', 'nosniff');
    c.header('referrer-policy', 'no-referrer');
    if (!hosts.has((c.req.header('host') ?? '').toLowerCase())) return c.text('Host が正しくありません\n', 403);
    const writes = c.req.method === 'PUT' || c.req.method === 'POST' || c.req.method === 'DELETE';
    const origin = c.req.header('origin');
    if (writes && origin !== undefined && !origins.has(origin)) return c.text('Origin が正しくありません\n', 403);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      if (err.status === 413) c.header('connection', 'close');
      return c.json({ ok: false, error: err.message }, err.status);
    }
    if (err instanceof HTTPException) return err.getResponse();
    return c.json({ ok: false, error: `サーバーの内部エラー: ${err.message}` }, 500);
  });

  // ブラウザが自動で取りに来る。何も返さない（コンソールに 404 が出ないように）
  app.get('/favicon.ico', (c) => c.body(null, 204));

  app.all('/s/:session', (c) => {
    if (c.req.method !== 'GET') return c.text('GET だけです\n', 405);
    const url = new URL(c.req.url);
    const t = url.searchParams.get('t');
    if (t !== null && sameToken(t)) {
      url.searchParams.delete('t');
      c.header('set-cookie', `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/`);
      return c.redirect(url.pathname + url.search, 302);
    }
    if (!authed(c)) {
      return c.text(
        '認証できません。oshiete open で表示された URL（?t= が付いたもの）から、開き直してください。\n',
        401,
      );
    }
    const id = sessionIdOf(c);
    const session = id === undefined ? undefined : sessions.findById(id);
    if (session === undefined) return c.text('セッションがありません\n', 404);
    const html = renderHtml({
      template: template(),
      survey: session.raw,
      meta: { hash: session.hash, built: clock.now() },
      live: { session: session.id, api: `/api/s/${session.id}` },
    });
    return c.html(html);
  });

  // ここから下は、合言葉が要る
  const requireToken: MiddlewareHandler = async (c, next) => {
    if (!authed(c))
      return c.json(
        { ok: false, error: '認証が必要です（oshiete open で表示された URL から開き直してください）' },
        401,
      );
    await next();
  };
  app.use('/api/*', requireToken);
  app.use('/vendor/*', requireToken);

  app.get('/api/ping', (c) => c.json({ ok: true, pid: process.pid }));

  app.all('/vendor/mermaid.min.js', (c) => {
    if (c.req.method !== 'GET') return c.text('GET だけです\n', 405);
    let data: Buffer;
    try {
      data = fs.readFileSync(path.join(publicDir, 'mermaid.min.js'));
    } catch (e) {
      if (errnoOf(e) !== 'ENOENT') throw e;
      return c.text('mermaid がありません\n', 404);
    }
    return c.body(new Uint8Array(data), 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'private, max-age=3600',
    });
  });

  // /api/s/:session/*：セッション名の検査 → セッションの有無 → 操作
  app.use('/api/s/:session/*', async (c, next) => {
    const id = sessionIdOf(c);
    if (id === undefined || sessions.findById(id) === undefined) return noSession(c);
    await next();
  });

  const idOf = (c: Context): SessionId => {
    const id = sessionIdOf(c);
    if (id === undefined) throw new HttpError(404, 'セッションがありません');
    return id;
  };

  app.all('/api/s/:session/state', async (c) => {
    const id = idOf(c);
    if (c.req.method === 'GET') {
      const session = sessions.findById(id);
      if (session === undefined) return noSession(c);
      const body: StateResponse = { ...surveyPayload(session), state: session.sheet };
      return c.json(body);
    }
    if (c.req.method === 'PUT') {
      const r = await autosave(deps, id, await readJsonBody(c));
      return r.ok ? c.json({ ok: true, updatedAt: r.value.updatedAt }) : fail(c, r.errors);
    }
    return c.json({ ok: false, error: 'GET か PUT です' }, 405);
  });

  app.all('/api/s/:session/submit', async (c) => {
    if (c.req.method !== 'POST') return c.json({ ok: false, error: 'POST です' }, 405);
    const r = await submitAnswers(deps, idOf(c), await readJsonBody(c));
    return r.ok ? c.json({ ok: true, ...r.value }) : fail(c, r.errors);
  });

  app.all('/api/s/:session/more', async (c) => {
    if (c.req.method !== 'POST') return c.json({ ok: false, error: 'POST です' }, 405);
    const r = await requestMore(deps, idOf(c), await readJsonBody(c));
    return r.ok ? c.json({ ok: true, ...r.value }) : fail(c, r.errors);
  });

  app.all('/api/s/:session/close', async (c) => {
    if (c.req.method !== 'POST') return c.json({ ok: false, error: 'POST です' }, 405);
    const body = parseCloseBody(await readJsonBody(c, false));
    if (!body.ok) return fail(c, [{ kind: 'invalid-input', issues: body.errors }]);
    const r = await closeByCustomer(deps, idOf(c), body.value.message);
    return r.ok ? c.json({ ok: true }) : fail(c, r.errors);
  });

  app.all('/api/s/:session/notify', async (c) => {
    if (c.req.method !== 'POST') return c.json({ ok: false, error: 'POST です' }, 405);
    const body = NotifyBody.safeParse(await readJsonBody(c, false));
    if (!body.success) throw new HttpError(400, 'events は、"survey"・"closed" の配列にしてください');
    return c.json({ ok: true, sent: publisher.publish(idOf(c), body.data.events ?? ['survey']) });
  });

  app.all('/api/s/:session/events', (c) => {
    if (c.req.method !== 'GET') return c.json({ ok: false, error: 'GET です' }, 405);
    const id = idOf(c);
    if (hub.size() >= MAX_EVENTS) return c.json({ ok: false, error: '接続が多すぎます' }, 503);
    const res = streamSSE(c, async (stream) => {
      const end = Promise.withResolvers<void>();
      // 書き込みの失敗（切断）は、Hono が握りつぶす。後始末は、onAbort（切断）で行う
      const unsubscribe = hub.subscribe(
        id,
        (event, data) => void stream.writeSSE({ event, data: JSON.stringify(data) }),
      );
      const ping = setInterval(() => void stream.write(': ping\n\n'), pingMs);
      stream.onAbort(end.resolve);
      try {
        await stream.write('retry: 3000\n\n');
        await end.promise;
      } finally {
        clearInterval(ping);
        unsubscribe();
      }
    });
    res.headers.set('cache-control', 'no-store');
    res.headers.set('x-accel-buffering', 'no');
    return res;
  });

  app.all('/api/*', (c) => c.json({ ok: false, error: '見つかりません' }, 404));
  app.notFound((c) => c.json({ ok: false, error: '見つかりません' }, 404));
  return app;
}

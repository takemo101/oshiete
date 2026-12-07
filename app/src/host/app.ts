// ホスト型（Cloudflare Workers）の HTTP（Hono）。薄く：検査 → ユースケース（shared/host）→ 応答。`node:*` を使わない（Workers でも Node でも動く）。
// `app.request()` で、ポートを開かずに試せる。経路・認証の契約は docs/design.md「ホスト型」。
//
//   管理者（Basic か Cloudflare Access）  GET /admin・/admin.js・/admin.css・/api/admin/*（定義・単体 HTML の書き出しも）
//   回答者（パスワード→署名つきクッキー）  GET /s/:id・POST /s/:id/unlock・/api/s/:id/*
//   回答者（招待の URL→署名つきクッキー）  GET /s/:id/i/:token（303 で /s/:id へ）・GET /s/:id・/api/s/:id/*
//   MCP（API キー）  POST /mcp（Bearer osk_…。管理者の Basic・Access は、受けない）
//   公開  GET /・/theme.js・/vendor/mermaid.min.js・/assets/*
//
// 守り：どの応答にも no-store・nosniff。`/api/` の書き込みは `X-Requested-With: oshiete` が要り、`Origin` があれば自分のオリジンだけ。
// 閲覧禁止（hidden）のアンケートは、回答者の経路すべてで、存在しないものと同じ 404。
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import {
  AccessKeysUnavailable,
  ADMIN_LIMIT,
  type Admin,
  accessUserName,
  addInvites,
  adminAggregate,
  adminDefinition,
  adminResponses,
  adminTable,
  authenticateAdmin,
  authenticateApiKey,
  changePassword,
  closeSurvey,
  createInviteSigner,
  createKey,
  createPassSigner,
  deleteKey,
  describeHostError,
  effectiveStatus,
  getAdminSurvey,
  type HostCore,
  type HostError,
  hideSurvey,
  type InviteEntry,
  invariant,
  inviteCookieName,
  inviteForCookie,
  inviteUrl,
  isAccessAdmin,
  isThrottled,
  listAdminSurveys,
  listInvitesAdmin,
  listKeys,
  missingPlaceholder,
  newPid,
  openForRespondent,
  openInvite,
  PASS_MAX_AGE_SECONDS,
  type Pass,
  type Pid,
  parseAdmins,
  parseFocusBody,
  parseOpsBody,
  parseSubmitBody,
  parseSurveyId,
  passCookieName,
  patchInvite,
  pidOfInvite,
  publishState,
  publishSurvey,
  reissueInvite,
  removeInvite,
  removeResponse,
  removeSurvey,
  renderHtml,
  renderOfflineHtml,
  reopenSurvey,
  respondentMeta,
  respondentState,
  revokeInvite,
  ridOf,
  type StoredSurvey,
  type SurveyId,
  saveResponse,
  stripForCustomer,
  THEME_BOOT_SCRIPT,
  throttleKey,
  unlockSurvey,
  usesMermaid,
  verifyAccessJwt,
} from '../shared';
import { HttpError, LIMITS, readJson, readText } from './body';
import type { HostDeps } from './deps';
import { handleRpc, mcpParseError, SUPPORTED_VERSIONS } from './mcp';
import {
  type GateNotice,
  gatePage,
  invitePromptPage,
  inviteRevokedPage,
  linkUnavailablePage,
  notFoundPage,
  rootPage,
  throttledPage,
} from './pages';

/** 回答の画面の CSP。画面は、1 つの HTML にスクリプトを埋めてある（`'unsafe-inline'`）。通信は、同じオリジンだけ */
const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data: https: http:",
  'font-src data:',
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');
/** 管理画面の CSP：スクリプトは、同じオリジンの `/admin.js` だけ */
const ADMIN_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');
/** サーバーの簡素な HTML（入口・パスワード・見つかりません）の CSP。スクリプトは、同じオリジンの `/theme.js`（外観の反映）だけ */
const PLAIN_CSP =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

type FailStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429;

function statusOf(e: HostError): FailStatus {
  switch (e.kind) {
    case 'not-found':
    case 'response-not-found':
    case 'invite-not-found':
    case 'key-not-found':
      return 404;
    case 'invalid-input':
    case 'invalid-key':
    case 'invalid-name':
    case 'confirm-required':
      return 400;
    case 'invite-revoked':
      return 403;
    case 'unauthorized':
      return 401;
    case 'wrong-password':
      return 401;
    case 'closed':
    case 'definition-changed':
    case 'share-changed':
    case 'access-changed':
    case 'duplicate-name':
    case 'not-invite-survey':
    case 'not-password-survey':
    case 'invite-limit':
    case 'key-limit':
    case 'has-responses':
    case 'already-exists':
      return 409;
    case 'too-large':
      return 413;
    case 'throttled':
      return 429;
  }
}

type Respondent = { readonly kind: 'anonymous' } | { readonly kind: 'invite'; readonly name: string };

interface Vars {
  /** その人から見たアンケート（招待のときは、期限が、招待者の期限との早いほう） */
  survey: StoredSurvey;
  pid: Pid;
  respondent: Respondent;
  /** 管理者の経路を通った人（Basic：ユーザー名、Access：メールアドレス・`token:<クライアント ID>`） */
  adminUser: string;
}
type AppEnv = { Variables: Vars };

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  woff2: 'font/woff2',
};
const contentTypeOf = (file: string): string =>
  CONTENT_TYPES[file.split('.').pop() ?? ''] ?? 'application/octet-stream';

/** Cloudflare Access が、ログイン後に付ける Cookie（JWT） */
const ACCESS_COOKIE = 'CF_Authorization';
const WWW_AUTHENTICATE = 'Basic realm="oshiete", charset="UTF-8"';
const defaultClientIp = (req: Request): string => req.headers.get('cf-connecting-ip') ?? 'unknown';

export function createHostApp(deps: HostDeps): Hono<AppEnv> {
  invariant(deps.secrets.sessionSecret.length >= 16, 'OSHIETE_SESSION_SECRET は、16 字以上にしてください');
  const core: HostCore = { repo: deps.repo, clock: deps.clock, random: deps.random };
  const signer = createPassSigner(deps.secrets.sessionSecret);
  const inviteSigner = createInviteSigner(deps.secrets.sessionSecret);
  let adminList: Promise<readonly Admin[]> | undefined;
  const admins = (): Promise<readonly Admin[]> => {
    adminList ??= parseAdmins(deps.secrets.admins);
    return adminList;
  };
  const ipOf = (c: Context): string => (deps.clientIp ?? defaultClientIp)(c.req.raw, c.env);
  const nowMs = (): number => Date.parse(deps.clock.now());

  const failJson = (c: Context, e: HostError): Response => {
    const messages = describeHostError(e);
    const text = messages.join('\n');
    // `kind`＝機械が読む名前。`error`・`message`＝日本語の文（同じ）。`names`＝該当の名前（招待者の名前の不正・重複）
    return c.json(
      {
        ok: false,
        kind: e.kind,
        error: text,
        message: text,
        errors: messages,
        ...(e.kind === 'duplicate-name' || e.kind === 'invalid-name' ? { names: e.names } : {}),
      },
      statusOf(e),
    );
  };
  /** 存在しない・閲覧禁止（区別しない） */
  const notFoundJson = (c: Context): Response => failJson(c, { kind: 'not-found' });
  const notFoundHtml = (c: Context): Response => c.html(notFoundPage(), 404, { 'content-security-policy': PLAIN_CSP });
  const surveyIdOf = (c: Context): SurveyId | undefined => {
    const id = parseSurveyId(c.req.param('id') ?? '');
    return id.ok ? id.value : undefined;
  };

  const app = new Hono<AppEnv>();

  // どの応答にも付ける（応答の作り方に依らず、最後に、複製して付ける）
  app.use('*', async (c, next) => {
    await next();
    const res = new Response(c.res.body, c.res);
    res.headers.set('x-content-type-options', 'nosniff');
    // no-referrer だと、Chrome は、同じオリジンのフォームの POST に `Origin: null` を付ける（Origin の検査が通らない）。外へは、送らない
    if (!res.headers.has('referrer-policy')) res.headers.set('referrer-policy', 'same-origin');
    if (!res.headers.has('cache-control')) res.headers.set('cache-control', 'no-store');
    c.res = res;
  });

  /* ---------- 管理者：Basic か Cloudflare Access（失敗は 401・Access で名簿にない人は 403。理由は出さない） ---------- */
  const adminAuth = deps.adminAuth ?? { mode: 'basic' };
  invariant(
    adminAuth.mode !== 'access' || deps.accessKeys !== undefined,
    'access には、accessKeys（公開鍵の入手先）が要ります',
  );
  const adminReply = (
    c: Context,
    status: 401 | 403 | 429 | 503,
    message: string,
    headers?: Record<string, string>,
  ): Response =>
    c.req.path.startsWith('/api/')
      ? c.json({ ok: false, ...(status === 503 ? { kind: 'auth-unavailable' } : {}), error: message }, status, headers)
      : c.text(`${message}\n`, status, headers);

  const requireBasicAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
    const key = await throttleKey('admin', '-', ipOf(c));
    if (await isThrottled(deps.repo.attempts, key, nowMs(), ADMIN_LIMIT)) {
      return c.json({ ok: false, error: '試行が多すぎます。しばらくしてから、やり直してください' }, 429);
    }
    const user = await authenticateAdmin(await admins(), c.req.header('authorization'));
    if (user === undefined) {
      await deps.repo.attempts.record(key, nowMs());
      return adminReply(c, 401, '認証が必要です', { 'www-authenticate': WWW_AUTHENTICATE });
    }
    c.set('adminUser', user);
    await next();
  };

  /** Access：JWT（ヘッダー、なければ Cookie）を、公開鍵で検証してから、名簿と照らす。検証の前に、ヘッダーを信用しない */
  const requireAccessAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (adminAuth.mode === 'misconfigured') return adminReply(c, 503, `oshiete: ${adminAuth.reason}`);
    invariant(adminAuth.mode === 'access' && deps.accessKeys !== undefined, '到達しない：Access の設定');
    const token = c.req.header('cf-access-jwt-assertion') ?? getCookie(c, ACCESS_COOKIE);
    if (token === undefined || token === '') return adminReply(c, 401, '認証が必要です');
    let verified: Awaited<ReturnType<typeof verifyAccessJwt>>;
    try {
      verified = await verifyAccessJwt(token, adminAuth, deps.accessKeys, nowMs());
    } catch (e) {
      if (!(e instanceof AccessKeysUnavailable)) throw e;
      console.error('oshiete host:', e);
      return adminReply(c, 503, 'oshiete: Access の公開鍵を取得できません。しばらくしてから、やり直してください');
    }
    if (!verified.ok) return adminReply(c, 401, '認証が必要です');
    if (!isAccessAdmin(adminAuth.admins, verified.value))
      return adminReply(c, 403, 'この管理画面を使う権限がありません');
    c.set('adminUser', accessUserName(verified.value));
    await next();
  };

  const requireAdmin: MiddlewareHandler<AppEnv> = adminAuth.mode === 'basic' ? requireBasicAdmin : requireAccessAdmin;
  app.use('/admin', requireAdmin);
  app.use('/admin.js', requireAdmin);
  app.use('/admin.css', requireAdmin);
  app.use('/api/admin/*', requireAdmin);

  /* ---------- CSRF：書き込みは、自分のオリジンから。`/api/` は、独自のヘッダーも要る ---------- */
  app.use('*', async (c, next) => {
    const reads = c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS';
    if (!reads) {
      const origin = c.req.header('origin');
      if (origin !== undefined && origin !== new URL(c.req.url).origin)
        return c.text('Origin が正しくありません\n', 403);
      if (c.req.path.startsWith('/api/') && c.req.header('x-requested-with') !== 'oshiete') {
        return c.json({ ok: false, error: 'X-Requested-With: oshiete のヘッダーが必要です' }, 403);
      }
    }
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      if (err.status === 413) c.header('connection', 'close');
      return c.json({ ok: false, error: err.message }, err.status);
    }
    if (err instanceof HTTPException) return err.getResponse();
    // 保存先の破損・設定の誤り（Defect・Fault）。詳細は、応答に出さない（ログへ）
    console.error('oshiete host:', err);
    return c.json({ ok: false, error: 'サーバーの内部エラーです' }, 500);
  });
  app.notFound((c) =>
    c.req.path.startsWith('/api/') ? c.json({ ok: false, error: '見つかりません' }, 404) : notFoundHtml(c),
  );

  /* ---------- 公開 ---------- */
  app.get('/', (c) => c.html(rootPage(), 200, { 'content-security-policy': PLAIN_CSP }));
  app.get('/favicon.ico', (c) => c.body(null, 204));
  // 保存された外観を、描く前に `<html data-theme>` へ反映する（簡素なページと管理画面が読む。中身は、固定の短い文）
  app.get('/theme.js', (c) => c.body(THEME_BOOT_SCRIPT, 200, { 'content-type': 'text/javascript; charset=utf-8' }));

  const asset = async (name: string, contentType: string, headers: Record<string, string> = {}): Promise<Response> => {
    const got = await deps.assets.get(name);
    if (got === undefined || !got.ok) return new Response('見つかりません\n', { status: 404 });
    return new Response(got.body, { status: 200, headers: { 'content-type': contentType, ...headers } });
  };
  // 中身は秘密でない（画面の部品）。キャッシュしてよい
  app.get('/vendor/mermaid.min.js', () =>
    asset('mermaid.min.js', 'text/javascript; charset=utf-8', { 'cache-control': 'public, max-age=3600' }),
  );
  app.get('/assets/:file', async (c) => {
    const file = c.req.param('file');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file)) return c.text('見つかりません\n', 404);
    return await asset(`assets/${file}`, contentTypeOf(file), { 'cache-control': 'public, max-age=3600' });
  });

  /* ---------- 回答者：入る ---------- */
  /** クッキーの署名・対象・期間が正しければ、その中身（パスワードの版は、見ない：呼ぶ側が決める） */
  const passOf = async (c: Context, sid: SurveyId): Promise<Pass | undefined> => {
    const token = getCookie(c, passCookieName(sid));
    if (token === undefined) return undefined;
    const pass = await signer.verify(token, nowMs());
    return pass?.sid === sid ? pass : undefined;
  };
  const issuePass = async (c: Context, survey: StoredSurvey, pid: Pid): Promise<void> => {
    const token = await signer.sign({ sid: survey.id, pid, pv: survey.passwordVersion, iat: nowMs() });
    setCookie(c, passCookieName(survey.id), token, {
      httpOnly: true,
      secure: true,
      // Lax：他サイト（メール・Slack）のリンクから開いても、入ったままにする。書き込みは、独自のヘッダーと Origin の検査で守る
      sameSite: 'Lax',
      path: '/',
      maxAge: PASS_MAX_AGE_SECONDS,
    });
  };

  /** 招待のクッキーから、いまの招待者（`tokenVersion`・取り消し・期限は、毎回、保存された行で確かめる）。使えなければ undefined */
  const entryOf = async (c: Context, survey: StoredSurvey): Promise<InviteEntry | undefined> => {
    const token = getCookie(c, inviteCookieName(survey.id));
    if (token === undefined) return undefined;
    const pass = await inviteSigner.verify(token, nowMs());
    return pass?.sid === survey.id ? inviteForCookie(core, survey, pass) : undefined;
  };
  /** 招待のクッキー：期限は、その人の期限（なければ 30 日）。Secure は、https のときだけ（手元の http でも動く） */
  const issueInvitePass = async (c: Context, entry: InviteEntry): Promise<void> => {
    const token = await inviteSigner.sign({
      sid: entry.survey.id,
      iid: entry.invite.id,
      tv: entry.invite.tokenVersion,
      iat: nowMs(),
    });
    const left =
      entry.survey.deadline === null ? Number.NaN : Math.ceil((Date.parse(entry.survey.deadline) - nowMs()) / 1000);
    setCookie(c, inviteCookieName(entry.survey.id), token, {
      httpOnly: true,
      secure: new URL(c.req.url).protocol === 'https:',
      sameSite: 'Lax',
      path: '/',
      maxAge: left > 0 ? Math.min(left, PASS_MAX_AGE_SECONDS) : PASS_MAX_AGE_SECONDS,
    });
  };

  /** 画面の雛形（`app.html`）。ないものは、配備の誤り（Defect） */
  const pageTemplate = async (): Promise<string> => {
    const template = await deps.assets.get('app.html');
    invariant(template?.ok, '画面（app.html）の静的アセットがありません');
    const text = await template.text();
    const missing = missingPlaceholder(text);
    invariant(missing === undefined, `画面（app.html）に ${missing} がありません`);
    return text;
  };

  /** 回答の画面（単体 HTML）。`survey` は、その人から見たもの（期限が、招待者の期限との早いほう） */
  const servePage = async (c: Context, survey: StoredSurvey, respondent: Respondent): Promise<Response> => {
    const html = renderHtml({
      template: await pageTemplate(),
      survey: survey.definition,
      meta: { hash: survey.hash, built: deps.clock.now() },
      live: {
        session: survey.id,
        api: `/api/s/${survey.id}`,
        mode: 'host',
        share: survey.share,
        deadline: survey.deadline,
        respondent,
      },
    });
    return c.html(html, 200, { 'content-security-policy': PAGE_CSP });
  };

  app.get('/s/:id', async (c) => {
    const id = surveyIdOf(c);
    if (id === undefined) return notFoundHtml(c);
    const opened = await openForRespondent(core, id);
    if (!opened.ok) return notFoundHtml(c);
    const survey = opened.value;
    if (survey.access === 'invite') {
      const entry = await entryOf(c, survey);
      if (entry === undefined) return c.html(invitePromptPage(), 200, { 'content-security-policy': PLAIN_CSP });
      return servePage(c, entry.survey, { kind: 'invite', name: entry.invite.name });
    }
    let pass = await passOf(c, id);
    if (pass?.pv !== survey.passwordVersion) pass = undefined;
    if (pass === undefined) {
      if (survey.passwordHash !== null) {
        return c.html(gatePage(survey, null), 200, { 'content-security-policy': PLAIN_CSP });
      }
      // パスワードなし：URL を知っていれば入れる。匿名の ID だけを、クッキーで渡す
      await issuePass(c, survey, newPid(deps.random));
    }
    return servePage(c, survey, { kind: 'anonymous' });
  });

  // 招待の URL：有効なら、クッキーを付けて、token の無い URL へ 303（アドレスバー・履歴に、token を残さない）。
  // 知らない token・形の不正・別のアンケートの token は、どれも同じ 404（失敗は、IP ごとに数える）
  app.get('/s/:id/i/:token', async (c) => {
    const noStore = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
    const id = surveyIdOf(c);
    const opened = id === undefined ? undefined : await openInvite(core, id, c.req.param('token'), ipOf(c));
    if (id === undefined || opened === undefined) {
      return c.html(linkUnavailablePage(), 404, { ...noStore, 'content-security-policy': PLAIN_CSP });
    }
    if (!opened.ok) {
      const [error] = opened.errors;
      invariant(error !== undefined, '失敗には、理由が 1 つ以上あります');
      const [page, status] =
        error.kind === 'throttled'
          ? ([throttledPage(), 429] as const)
          : error.kind === 'invite-revoked'
            ? ([inviteRevokedPage(), 403] as const)
            : ([linkUnavailablePage(), 404] as const);
      return c.html(page, status, { ...noStore, 'content-security-policy': PLAIN_CSP });
    }
    await issueInvitePass(c, opened.value);
    c.header('cache-control', 'no-store');
    c.header('referrer-policy', 'no-referrer');
    return c.redirect(`/s/${id}`, 303);
  });

  app.post('/s/:id/unlock', async (c) => {
    const asJson = (c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json');
    const id = surveyIdOf(c);
    if (id === undefined) return asJson ? notFoundJson(c) : notFoundHtml(c);
    let password: unknown;
    if (asJson) {
      const body = await readJson(c, LIMITS.unlock);
      password = typeof body === 'object' && body !== null && 'password' in body ? body.password : undefined;
    } else {
      password = new URLSearchParams(await readText(c, LIMITS.unlock)).get('password') ?? undefined;
    }
    const unlocked = await unlockSurvey(core, id, password, ipOf(c));
    if (!unlocked.ok) {
      const [error] = unlocked.errors;
      invariant(error !== undefined, '失敗には、理由が 1 つ以上あります');
      if (asJson) return failJson(c, error);
      if (error.kind === 'wrong-password' || error.kind === 'throttled') {
        const notice: GateNotice = error.kind === 'wrong-password' ? 'wrong' : 'throttled';
        const survey = await core.repo.getSurvey(id);
        invariant(survey !== undefined, 'アンケートが、検査の途中で消えました');
        return c.html(gatePage(survey, notice), statusOf(error) === 429 ? 429 : 401, {
          'content-security-policy': PLAIN_CSP,
        });
      }
      return notFoundHtml(c);
    }
    // 以前の ID（署名が正しいクッキー）があれば引き継ぐ：パスワードを変えたあとも、自分の回答に戻れる
    const before = await passOf(c, id);
    await issuePass(c, unlocked.value, before?.pid ?? newPid(deps.random));
    return asJson ? c.json({ ok: true }) : c.redirect(`/s/${id}`, 303);
  });

  /* ---------- 回答者：API（パスワードを入れた人だけ） ---------- */
  app.use('/api/s/:id/*', async (c, next) => {
    const id = surveyIdOf(c);
    if (id === undefined) return notFoundJson(c);
    const opened = await openForRespondent(core, id);
    if (!opened.ok) return notFoundJson(c);
    const survey = opened.value;
    if (survey.access === 'invite') {
      // 招待：毎回、保存された招待者の行で確かめる（再発行・取り消しが、すぐ効く）
      const entry = await entryOf(c, survey);
      if (entry === undefined)
        return c.json({ ok: false, error: '認証が必要です（招待のリンクから、開き直してください）' }, 401);
      c.set('survey', entry.survey);
      c.set('pid', pidOfInvite(entry.invite.id));
      c.set('respondent', { kind: 'invite', name: entry.invite.name });
      await next();
      return;
    }
    const pass = await passOf(c, id);
    if (pass === undefined || pass.pv !== survey.passwordVersion) {
      return c.json({ ok: false, error: '認証が必要です（パスワードを入力してください）' }, 401);
    }
    c.set('survey', survey);
    c.set('pid', pass.pid);
    c.set('respondent', { kind: 'anonymous' });
    await next();
  });

  /** 招待（記名）のとき、回答者名は、招待者の名前 */
  const nameOf = (c: Context<AppEnv>): string | undefined => {
    const respondent = c.get('respondent');
    return respondent.kind === 'invite' ? respondent.name : undefined;
  };

  /** 共有のしかたの違う経路は、存在しない（配布は `state`、共同回答は `room`） */
  const onlyFor =
    (share: StoredSurvey['share']): MiddlewareHandler<AppEnv> =>
    async (c, next) => {
      if (c.get('survey').share !== share) return notFoundJson(c);
      await next();
    };
  app.use('/api/s/:id/state', onlyFor('distribute'));
  app.use('/api/s/:id/room', onlyFor('collaborate'));
  app.use('/api/s/:id/room/*', onlyFor('collaborate'));

  app.get('/api/s/:id/state', async (c) =>
    c.json(await respondentState(core, c.get('survey'), c.get('pid'), nameOf(c))),
  );

  app.put('/api/s/:id/state', async (c) => {
    const saved = await saveResponse(core, c.get('survey'), c.get('pid'), await readJson(c, LIMITS.respondent), {
      submit: false,
      respondent: nameOf(c),
    });
    return saved.ok ? c.json({ ok: true, updatedAt: saved.value.updatedAt }) : failJson(c, first(saved.errors));
  });

  /** 参照のみ・期限切れなら、書けない（これまでと同じ 409） */
  const closedJson = (c: Context<AppEnv>): Response | undefined =>
    effectiveStatus(c.get('survey'), deps.clock.now()) === 'open' ? undefined : failJson(c, { kind: 'closed' });
  const invalidJson = (c: Context, issues: readonly { path: string; message: string }[]): Response =>
    failJson(c, { kind: 'invalid-input', issues });

  app.post('/api/s/:id/submit', async (c) => {
    const survey = c.get('survey');
    if (survey.share === 'collaborate') {
      const closed = closedJson(c);
      if (closed !== undefined) return closed;
      const name = parseSubmitBody(await readJson(c, LIMITS.room, false));
      if (!name.ok) return invalidJson(c, name.errors);
      const submitted = await deps.rooms.submit(survey.id, { pid: c.get('pid'), name: name.value });
      if (!submitted.ok) return failJson(c, first(submitted.errors));
      return c.json({ ok: true, updatedAt: submitted.value.updatedAt, submittedAt: submitted.value.submittedAt });
    }
    const saved = await saveResponse(core, survey, c.get('pid'), await readJson(c, LIMITS.respondent), {
      submit: true,
      respondent: nameOf(c),
    });
    return saved.ok
      ? c.json({ ok: true, updatedAt: saved.value.updatedAt, submittedAt: saved.value.submittedAt })
      : failJson(c, first(saved.errors));
  });

  /* ---------- 回答者：共同回答の部屋（1 つの回答を、全員で編集する） ---------- */
  app.get('/api/s/:id/room', async (c) => {
    const survey = c.get('survey');
    const room = await deps.rooms.snapshot(survey.id);
    return c.json({
      survey: stripForCustomer(survey.definition),
      hash: survey.hash,
      room,
      you: ridOf(c.get('pid')),
      meta: respondentMeta(survey, deps.clock.now(), room.submittedAt),
    });
  });

  app.post('/api/s/:id/room/ops', async (c) => {
    const closed = closedJson(c);
    if (closed !== undefined) return closed;
    const body = parseOpsBody(await readJson(c, LIMITS.room));
    if (!body.ok) return invalidJson(c, body.errors);
    const { name, ops, focus } = body.value;
    const applied = await deps.rooms.apply(c.get('survey').id, { pid: c.get('pid'), name }, ops, focus);
    if (!applied.ok) return failJson(c, first(applied.errors));
    return c.json({ ok: true, ...applied.value });
  });

  app.post('/api/s/:id/room/focus', async (c) => {
    const closed = closedJson(c);
    if (closed !== undefined) return closed;
    const body = parseFocusBody(await readJson(c, LIMITS.room));
    if (!body.ok) return invalidJson(c, body.errors);
    await deps.rooms.focus(c.get('survey').id, { pid: c.get('pid'), name: body.value.name }, body.value.qid);
    return c.body(null, 204);
  });

  // SSE。参照のみのときも、つながる（`snapshot` のあとに `closed` が来て、終わる）
  app.get('/api/s/:id/room/events', async (c) => {
    const stream = await deps.rooms.events(c.get('survey').id, {
      lastEventId: lastEventIdOf(c.req.header('last-event-id')),
      you: ridOf(c.get('pid')),
    });
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        // リバースプロキシに、ためさせない
        'x-accel-buffering': 'no',
      },
    });
  });

  /* ---------- MCP（API キー。管理者の Basic・Access は、受けない） ---------- */
  // POST だけ。認証は Bearer osk_…（ない・不正・期限切れ・削除済みは、区別せず 401）。Origin が他サイトなら、上の検査で 403。CORS は、開けない
  app.all('/mcp', async (c) => {
    if (c.req.method !== 'POST') return c.text('Method Not Allowed\n', 405, { allow: 'POST' });
    const auth = await authenticateApiKey(core, c.req.header('authorization'), ipOf(c));
    if (!auth.ok) {
      return first(auth.errors).kind === 'throttled'
        ? c.json({ error: '呼び出しが多すぎます。しばらくしてから、やり直してください' }, 429, { 'retry-after': '60' })
        : c.json({ error: '認証が必要です' }, 401, { 'www-authenticate': 'Bearer' });
    }
    const version = c.req.header('mcp-protocol-version');
    if (version !== undefined && !SUPPORTED_VERSIONS.some((v) => v === version)) {
      return c.json({ error: `プロトコルの版 ${version} は、使えません（${SUPPORTED_VERSIONS.join('・')}）` }, 400);
    }
    const text = await readText(c, LIMITS.admin);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      // 本文が JSON でない：JSON-RPC の parse error（Error。握り潰さず、応答で伝える）
      const reply = mcpParseError();
      return c.json(reply.body, 400);
    }
    const reply = await handleRpc(
      {
        version: deps.version ?? '0.0.0-dev',
        tool: {
          core,
          rooms: deps.rooms,
          origin: new URL(c.req.url).origin,
          scope: auth.value.scope,
          guides: deps.guides,
        },
      },
      body,
    );
    return reply.body === undefined
      ? new Response(null, { status: reply.status })
      : new Response(JSON.stringify(reply.body), {
          status: reply.status,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
  });

  /* ---------- 管理者 ---------- */
  const htmlAsset = (name: string): Promise<Response> =>
    asset(name, 'text/html; charset=utf-8', { 'content-security-policy': ADMIN_CSP });
  app.get('/admin', () => htmlAsset('admin.html'));
  app.get('/admin.js', () => asset('admin.js', 'text/javascript; charset=utf-8'));
  app.get('/admin.css', () => asset('admin.css', 'text/css; charset=utf-8'));

  /** `:id` を検査して、ユースケースを呼ぶ。失敗は、状態コードつきの JSON */
  const withId =
    (run: (c: Context, id: SurveyId) => Promise<Response>) =>
    async (c: Context): Promise<Response> => {
      const id = surveyIdOf(c);
      return id === undefined
        ? failJson(c, {
            kind: 'invalid-input',
            issues: [{ path: 'id', message: '英小文字・数字・ハイフンで、48 字以内' }],
          })
        : run(c, id);
    };
  const stateJson = (c: Context, survey: StoredSurvey): Response =>
    c.json({ ok: true, ...publishState(survey, deps.clock.now()) });

  app.get('/api/admin/whoami', (c) =>
    c.json({ auth: adminAuth.mode === 'access' ? 'access' : 'basic', user: c.get('adminUser') }),
  );

  /* ---------- 管理者：API キー（`/mcp` に入る鍵。管理者の認証だけ。キーでは、`/api/admin/*` に入れない） ---------- */
  app.get('/api/admin/keys', async (c) => c.json({ keys: await listKeys(core) }));
  app.post('/api/admin/keys', async (c) => {
    const created = await createKey(core, await readJson(c, LIMITS.unlock));
    return created.ok ? c.json(created.value, 201) : failJson(c, first(created.errors));
  });
  app.delete('/api/admin/keys/:id', async (c) => {
    const removed = await deleteKey(core, c.req.param('id') ?? '');
    return removed.ok ? c.json({ ok: true }) : failJson(c, first(removed.errors));
  });

  app.get('/api/admin/surveys', async (c) => c.json(await listAdminSurveys(core)));

  app.get(
    '/api/admin/surveys/:id',
    withId(async (c, id) => {
      const r = await getAdminSurvey(core, id);
      return r.ok ? c.json(r.value) : failJson(c, first(r.errors));
    }),
  );

  /* ---------- 管理者：招待者（URL は、追加・再発行の応答にだけ出る。一覧には、token・URL を含まない） ---------- */
  app.get(
    '/api/admin/surveys/:id/invites',
    withId(async (c, id) => {
      const r = await listInvitesAdmin(core, id);
      return r.ok ? c.json({ invites: r.value.invites }) : failJson(c, first(r.errors));
    }),
  );
  app.post(
    '/api/admin/surveys/:id/invites',
    withId(async (c, id) => {
      const r = await addInvites(core, id, await readJson(c, LIMITS.invites));
      if (!r.ok) return failJson(c, first(r.errors));
      const origin = new URL(c.req.url).origin;
      return c.json(
        {
          invites: r.value.map(({ invite, token }) => ({
            id: invite.id,
            name: invite.name,
            url: inviteUrl(origin, id, token),
            expiresAt: invite.expiresAt,
          })),
        },
        201,
      );
    }),
  );
  app.post(
    '/api/admin/surveys/:id/invites/:inviteId/reissue',
    withId(async (c, id) => {
      const r = await reissueInvite(core, id, c.req.param('inviteId') ?? '');
      if (!r.ok) return failJson(c, first(r.errors));
      const { invite, token } = r.value;
      return c.json({ id: invite.id, name: invite.name, url: inviteUrl(new URL(c.req.url).origin, id, token) });
    }),
  );
  app.post(
    '/api/admin/surveys/:id/invites/:inviteId/revoke',
    withId(async (c, id) => {
      const r = await revokeInvite(core, id, c.req.param('inviteId') ?? '');
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );
  app.patch(
    '/api/admin/surveys/:id/invites/:inviteId',
    withId(async (c, id) => {
      const r = await patchInvite(core, id, c.req.param('inviteId') ?? '', await readJson(c, LIMITS.unlock));
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );
  app.delete(
    '/api/admin/surveys/:id/invites/:inviteId',
    withId(async (c, id) => {
      const r = await removeInvite(core, id, c.req.param('inviteId') ?? '');
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );

  app.put(
    '/api/admin/surveys/:id',
    withId(async (c, id) => {
      const published = await publishSurvey(core, id, await readJson(c, LIMITS.admin), {
        force: c.req.query('force') === '1',
      });
      if (!published.ok) return failJson(c, first(published.errors));
      const { survey, created, password } = published.value;
      if (survey.share === 'collaborate') await deps.rooms.surveyChanged(id);
      return c.json({
        ok: true,
        url: `${new URL(c.req.url).origin}/s/${id}`,
        hash: survey.hash,
        created,
        ...publishState(survey, deps.clock.now()),
        ...(password !== undefined ? { password } : {}),
      });
    }),
  );

  app.post(
    '/api/admin/surveys/:id/password',
    withId(async (c, id) => {
      const changed = await changePassword(core, id, await readJson(c, LIMITS.unlock, false));
      if (!changed.ok) return failJson(c, first(changed.errors));
      const { password } = changed.value;
      return c.json({ ok: true, ...(password !== undefined ? { password } : {}) });
    }),
  );

  app.post(
    '/api/admin/surveys/:id/close',
    withId(async (c, id) => {
      const r = await closeSurvey(core, id, await readJson(c, LIMITS.unlock, false));
      if (!r.ok) return failJson(c, first(r.errors));
      if (r.value.share === 'collaborate') await deps.rooms.surveyChanged(id);
      return stateJson(c, r.value);
    }),
  );
  app.post(
    '/api/admin/surveys/:id/hide',
    withId(async (c, id) => {
      const r = await hideSurvey(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      if (r.value.share === 'collaborate') await deps.rooms.surveyChanged(id);
      return stateJson(c, r.value);
    }),
  );
  app.post(
    '/api/admin/surveys/:id/open',
    withId(async (c, id) => {
      const r = await reopenSurvey(core, id, await readJson(c, LIMITS.unlock, false));
      if (!r.ok) return failJson(c, first(r.errors));
      if (r.value.share === 'collaborate') await deps.rooms.surveyChanged(id);
      return stateJson(c, r.value);
    }),
  );

  app.delete(
    '/api/admin/surveys/:id',
    withId(async (c, id) => {
      const share = (await deps.repo.getSurvey(id))?.share;
      const r = await removeSurvey(core, id, c.req.query('confirm'));
      if (!r.ok) return failJson(c, first(r.errors));
      if (share === 'collaborate') await deps.rooms.surveyChanged(id);
      return c.json({ ok: true });
    }),
  );

  app.get(
    '/api/admin/surveys/:id/responses',
    withId(async (c, id) => {
      const r = await adminResponses(core, deps.rooms, id);
      return r.ok ? c.json(r.value) : failJson(c, first(r.errors));
    }),
  );
  app.get(
    '/api/admin/surveys/:id/aggregate',
    withId(async (c, id) => {
      const r = await adminAggregate(core, id);
      return r.ok ? c.json(r.value) : failJson(c, first(r.errors));
    }),
  );
  app.get(
    '/api/admin/surveys/:id/table.csv',
    withId(async (c, id) => {
      const r = await adminTable(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      return new Response(r.value, {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${id}-table.csv"`,
        },
      });
    }),
  );
  // 書き出し：どちらも、ダウンロードとして返す（`hidden` でも、管理者には出せる）
  const attachment = (body: string, contentType: string, filename: string): Response =>
    new Response(body, {
      headers: {
        'content-type': contentType,
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'no-store',
      },
    });
  app.get(
    '/api/admin/surveys/:id/definition',
    withId(async (c, id) => {
      const r = await adminDefinition(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      return attachment(
        `${JSON.stringify(r.value.definition, null, 2)}\n`,
        'application/json; charset=utf-8',
        `${id}.survey.json`,
      );
    }),
  );
  // `oshiete build` と同じ単体 HTML（顧客向けに、intent などを除く。サーバーにつながない。mermaid は、使う定義にだけ）
  app.get(
    '/api/admin/surveys/:id/html',
    withId(async (c, id) => {
      const r = await adminDefinition(core, id);
      if (!r.ok) return failJson(c, first(r.errors));
      const { definition, hash } = r.value;
      let mermaidSource: string | undefined;
      if (usesMermaid(definition)) {
        const mermaid = await deps.assets.get('mermaid.min.js');
        invariant(mermaid?.ok, 'mermaid.min.js の静的アセットがありません');
        mermaidSource = await mermaid.text();
      }
      const html = renderOfflineHtml({
        template: await pageTemplate(),
        survey: definition,
        hash,
        built: deps.clock.now(),
        ...(mermaidSource === undefined ? {} : { mermaidSource }),
      });
      return attachment(html, 'text/html; charset=utf-8', `${id}.html`);
    }),
  );
  app.delete(
    '/api/admin/surveys/:id/responses/:rid',
    withId(async (c, id) => {
      const r = await removeResponse(core, id, c.req.param('rid') ?? '');
      return r.ok ? c.json({ ok: true }) : failJson(c, first(r.errors));
    }),
  );

  return app;
}

/** `Last-Event-ID`（最後に受けた rev）。形が違えば、ないものとして扱う（`snapshot` から始まる） */
function lastEventIdOf(header: string | undefined): number | undefined {
  return header !== undefined && /^\d{1,15}$/.test(header) ? Number(header) : undefined;
}

function first(errors: readonly HostError[]): HostError {
  const [e] = errors;
  invariant(e !== undefined, '失敗には、理由が 1 つ以上あります');
  return e;
}

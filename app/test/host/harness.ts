// ホスト型のアプリのテストの道具：メモリの保存先・偽の静的アセット・進められる時計・要求の組み立て・クッキーの入れ物。
import { createHostApp } from '../../src/host/app';
import type { HostAssets } from '../../src/host/deps';
import { type HostRepository, InMemoryHostRepository, webRandom } from '../../src/shared';
import { FAKE_MERMAID, FAKE_TEMPLATE } from '../support/public-dir';

export const ORIGIN = 'https://oshiete.test';
export const ADMIN_USER = 'admin';
export const ADMIN_PASSWORD = 'admin-pass 日本語';
export const basic = (user: string, password: string): string =>
  `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;
export const ADMIN_AUTH = basic(ADMIN_USER, ADMIN_PASSWORD);

const ASSET_TEXT: Readonly<Record<string, string>> = {
  'app.html': FAKE_TEMPLATE,
  'admin.html': '<!doctype html><title>admin</title><script src="/admin.js"></script>',
  'admin.js': 'globalThis.__admin = true;',
  'admin.css': 'body{}',
  'mermaid.min.js': FAKE_MERMAID,
};
const assets: HostAssets = {
  async get(name) {
    const text = ASSET_TEXT[name];
    return text === undefined ? undefined : new Response(text);
  },
};

export interface CallInit {
  method?: string;
  /** JSON の本文 */
  json?: unknown;
  /** フォームの本文 */
  form?: Record<string, string>;
  authorization?: string;
  cookie?: string;
  headers?: Record<string, string>;
  /** `/api/` の書き込みに付ける `X-Requested-With`（既定は付ける） */
  csrf?: boolean;
  ip?: string;
}

/** クッキーの入れ物（Set-Cookie を覚えて、次の要求に付ける。`Max-Age=0` は消す） */
export class Jar {
  private readonly values = new Map<string, string>();
  take(res: Response): this {
    for (const line of res.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const at = pair.indexOf('=');
      this.values.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return this;
  }
  set(name: string, value: string): this {
    this.values.set(name, value);
    return this;
  }
  get(name: string): string | undefined {
    return this.values.get(name);
  }
  header(): string {
    return [...this.values].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

export function makeHarness(opts: { repo?: HostRepository; admins?: string } = {}) {
  let nowMs = Date.parse('2026-12-06T00:00:00.000Z');
  const repo = opts.repo ?? new InMemoryHostRepository();
  const app = createHostApp({
    repo,
    clock: { now: () => new Date(nowMs).toISOString() },
    random: webRandom,
    assets,
    secrets: {
      admins: opts.admins ?? `${ADMIN_USER}:${ADMIN_PASSWORD}`,
      sessionSecret: 'test-session-secret-0123456789',
    },
    clientIp: (req) => req.headers.get('x-test-ip') ?? 'test-ip',
  });

  async function call(path: string, init: CallInit = {}): Promise<Response> {
    const method = init.method ?? (init.json !== undefined || init.form !== undefined ? 'POST' : 'GET');
    const headers: Record<string, string> = { ...init.headers };
    let body: string | undefined;
    if (init.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(init.json);
    } else if (init.form !== undefined) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(init.form).toString();
    }
    if (init.authorization !== undefined) headers.authorization = init.authorization;
    if (init.cookie !== undefined) headers.cookie = init.cookie;
    if (init.ip !== undefined) headers['x-test-ip'] = init.ip;
    if (path.startsWith('/api/') && method !== 'GET' && init.csrf !== false) headers['x-requested-with'] = 'oshiete';
    return app.request(`${ORIGIN}${path}`, { method, headers, body });
  }

  /** 管理者として */
  const admin = (path: string, init: CallInit = {}): Promise<Response> =>
    call(path, { authorization: ADMIN_AUTH, ...init });

  return {
    app,
    repo,
    call,
    admin,
    advance: (ms: number) => {
      nowMs += ms;
    },
    now: () => new Date(nowMs).toISOString(),
  };
}
export type Harness = ReturnType<typeof makeHarness>;

export const json = async (res: Response): Promise<Record<string, unknown>> => {
  const body: unknown = await res.json();
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new Error('JSON のオブジェクトではありません');
  return Object.fromEntries(Object.entries(body));
};

/** 公開して、応答の JSON を返す（状態コードが 200 でなければ、テストを失敗させる） */
export async function publish(
  h: Harness,
  survey: Record<string, unknown>,
  extra: Record<string, unknown> = { share: 'distribute' },
  query = '',
): Promise<Record<string, unknown>> {
  const res = await h.admin(`/api/admin/surveys/${String(survey.id)}${query}`, {
    method: 'PUT',
    json: { survey, ...extra },
  });
  if (res.status !== 200) throw new Error(`公開に失敗: ${res.status} ${await res.text()}`);
  return json(res);
}

/** パスワードを入れて、クッキーを受け取る */
export async function enter(h: Harness, id: string, password: string, jar = new Jar()): Promise<Jar> {
  const res = await h.call(`/s/${id}/unlock`, { json: { password }, cookie: jar.header() });
  if (res.status !== 200) throw new Error(`入れません: ${res.status}`);
  return jar.take(res);
}

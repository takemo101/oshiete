// ホスト型のアプリのテストの道具：メモリの保存先・偽の静的アセット・進められる時計・要求の組み立て・クッキーの入れ物。
import { createHostApp } from '../../src/host/app';
import { D1HostRepository } from '../../src/host/d1-repository';
import type { HostAssets } from '../../src/host/deps';
import { RoomDurableObject } from '../../src/host/room-do';
import { DurableRoomPort } from '../../src/host/room-proxy';
import {
  type AccessKeys,
  type AdminAuthSetting,
  type Clock,
  type HostRepository,
  InMemoryHostRepository,
  InMemoryRoomPort,
  type RandomSource,
  type RoomPort,
  webRandom,
} from '../../src/shared';
import { FAKE_MERMAID, FAKE_TEMPLATE } from '../support/public-dir';
import { sqliteD1Factory } from '../support/sqlite-d1';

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

/** 部屋の実装：Node のインメモリ（`host dev`）と、Worker → Durable Object の経路（偽の `ctx.storage`・本物の SQL の D1 つき） */
export type RoomBackend = 'memory' | 'durable-object';
export const ROOM_BACKENDS: readonly RoomBackend[] = ['memory', 'durable-object'];

const newD1 = await sqliteD1Factory();
export const durableObjectsAvailable = newD1 !== undefined;

/** `ctx.storage` の偽物（SQLite バックエンドの DO と同じく、書くときに、構造化複製する） */
export class FakeDurableStorage {
  readonly data = new Map<string, unknown>();
  async get(key: string): Promise<unknown> {
    return this.data.get(key);
  }
  async list(options: { prefix: string }): Promise<Map<string, unknown>> {
    return new Map([...this.data].filter(([k]) => k.startsWith(options.prefix)).sort(([a], [b]) => a.localeCompare(b)));
  }
  async put(entries: Record<string, unknown>): Promise<void> {
    for (const [k, v] of Object.entries(entries)) this.data.set(k, structuredClone(v));
  }
  async deleteAll(): Promise<void> {
    this.data.clear();
  }
}

/** `env.ROOM` の偽物：名前（アンケートの id）ごとに、DO のインスタンスを 1 つ持つ。呼び出しは、`fetch` だけを通る */
export function fakeRoomNamespace(
  db: ConstructorParameters<typeof D1HostRepository>[0],
  options: { clock: Clock; pingMs?: number },
) {
  const storages = new Map<string, FakeDurableStorage>();
  const instances = new Map<string, RoomDurableObject>();
  const instanceOf = (name: string): RoomDurableObject => {
    let instance = instances.get(name);
    if (instance === undefined) {
      let storage = storages.get(name);
      if (storage === undefined) {
        storage = new FakeDurableStorage();
        storages.set(name, storage);
      }
      instance = new RoomDurableObject({ storage }, { DB: db }, options);
      instances.set(name, instance);
    }
    return instance;
  };
  return {
    idFromName: (name: string) => name,
    get: (id: unknown) => ({
      fetch: (input: string, init?: RequestInit) => instanceOf(String(id)).fetch(new Request(input, init)),
    }),
    /** DO を捨てる（メモリの状態が消える。保存（storage）は残る）＝ 退避・再起動 */
    evict: () => instances.clear(),
  };
}

/** 偽の乱数（決まった列。呼ぶたびに違う値）。同じ種なら、同じ列 */
export function seededRandom(seed = 1): RandomSource {
  let x = seed >>> 0;
  return {
    bytes(length) {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
        out[i] = x >>> 24;
      }
      return out;
    },
  };
}

export function makeHarness(
  opts: {
    repo?: HostRepository;
    admins?: string;
    rooms?: RoomBackend;
    pingMs?: number;
    adminAuth?: AdminAuthSetting;
    accessKeys?: AccessKeys;
    random?: RandomSource;
    /** MCP の書き方の文書。`null` で、なし（既定は、ある） */
    guides?: { schema: string; design: string } | null;
  } = {},
) {
  let nowMs = Date.parse('2026-12-06T00:00:00.000Z');
  const clock = { now: () => new Date(nowMs).toISOString() };
  let namespace: ReturnType<typeof fakeRoomNamespace> | undefined;
  let repo: HostRepository;
  let rooms: RoomPort;
  if (opts.rooms === 'durable-object') {
    if (newD1 === undefined) throw new Error('node:sqlite がありません（Durable Object のテストは、飛ばす）');
    const db = newD1();
    repo = new D1HostRepository(db);
    namespace = fakeRoomNamespace(db, { clock, pingMs: opts.pingMs });
    rooms = new DurableRoomPort(namespace);
  } else {
    repo = opts.repo ?? new InMemoryHostRepository();
    rooms = new InMemoryRoomPort({ repo, clock, pingMs: opts.pingMs });
  }
  const app = createHostApp({
    repo,
    rooms,
    clock,
    random: opts.random ?? webRandom,
    assets,
    secrets: {
      admins: opts.admins ?? `${ADMIN_USER}:${ADMIN_PASSWORD}`,
      sessionSecret: 'test-session-secret-0123456789',
    },
    adminAuth: opts.adminAuth,
    accessKeys: opts.accessKeys,
    guides:
      opts.guides === null
        ? undefined
        : (opts.guides ?? { schema: '# スキーマ\n定義の書き方', design: '# 設計\n質問の作り方' }),
    version: '1.2.3',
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
    rooms,
    namespace,
    call,
    admin,
    advance: (ms: number) => {
      nowMs += ms;
    },
    now: () => new Date(nowMs).toISOString(),
    nowMs: () => nowMs,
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

// ホスト型を Node で動かす（`oshiete host dev`・テスト）：同じ Hono のアプリ（host/app.ts）を、127.0.0.1 で待ち受ける。
// 保存は、ファイル（`FileHostRepository`）。共同回答の部屋は、メモリ（shared のインメモリの部屋。Workers の Durable Object と、同じ規則）。静的アセット（app.html・admin.html・admin.js・mermaid.min.js）は、`publicDir` から読む。
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { createAccessKeys, parseJwks } from '../host/access-keys';
import { createHostApp } from '../host/app';
import type { HostAssets } from '../host/deps';
import { EMBEDDED_VERSION, type Guides } from '../host/embedded';
import { type AccessKeys, AccessKeysUnavailable, adminAuthSetting, InMemoryRoomPort, webRandom } from '../shared';
import { errnoOf, readJsonFile, writeFileAtomic } from './files';
import { FileHostRepository } from './host-file-repository';

export interface HostDevOptions {
  /** 0 なら、空いているポート */
  readonly port: number;
  /** 保存先（JSON のファイル） */
  readonly dir: string;
  /** `OSHIETE_ADMINS` の中身 */
  readonly admins: string;
  /** クッキーの署名の鍵。なければ、`<dir>/session-secret` に作って使う（再起動しても、クッキーが有効） */
  readonly sessionSecret?: string;
  /** 管理者の認証の方式（`OSHIETE_AUTH`）。未指定は basic。access では、`admins` は、メールアドレス・`token:<クライアント ID>` の行 */
  readonly auth?: string;
  /** `OSHIETE_ACCESS_TEAM`・`OSHIETE_ACCESS_AUD`（access のとき。欠ければ、管理者の経路は 503） */
  readonly accessTeam?: string;
  readonly accessAud?: string;
  /**
   * `OSHIETE_ACCESS_JWKS_FILE`：公開鍵（JWKS）の JSON ファイル。**テスト・デモ用**で、あれば、Cloudflare から取らずに、これを使う
   * （Worker は、この経路を持たない。本物の Access の鍵は、ネットワークからだけ取る）。
   */
  readonly accessJwksFile?: string;
  /** app.html・admin.html・admin.js・mermaid.min.js の置き場 */
  readonly publicDir: string;
  /** MCP が返す書き方の文書（schema.md・design-guide.md）の置き場。なければ、`<publicDir>/../../references`（配布した skill の中の位置）。なければ、文書なし */
  readonly guidesDir?: string;
}

export interface RunningHostDev {
  readonly url: string;
  close(): Promise<void>;
}

function fileAssets(publicDir: string): HostAssets {
  const root = path.resolve(publicDir);
  return {
    async get(name) {
      const file = path.resolve(root, name);
      if (!file.startsWith(root + path.sep)) return undefined;
      try {
        return new Response(new Uint8Array(fs.readFileSync(file)));
      } catch (e) {
        if (errnoOf(e) === 'ENOENT' || errnoOf(e) === 'EISDIR') return undefined;
        throw e;
      }
    },
  };
}

/** 鍵：指定がなければ、保存先に作る（0600。秘密なので、ログ・出力に出さない） */
function sessionSecretOf(opts: HostDevOptions): string {
  if (opts.sessionSecret !== undefined) return opts.sessionSecret;
  const file = path.join(opts.dir, 'session-secret');
  const existing = readJsonFile(file);
  if (typeof existing === 'string' && existing.length >= 16) return existing;
  const created = crypto.randomBytes(32).toString('hex');
  writeFileAtomic(file, `${JSON.stringify(created)}\n`, 0o600);
  return created;
}

/** JWKS のファイル（テスト・デモ用）。読むたびに、ファイルから（鍵を差し替えて試せる） */
function fileAccessKeys(file: string): AccessKeys {
  return {
    async jwks() {
      let json: unknown;
      try {
        json = readJsonFile(file);
      } catch (e) {
        throw new AccessKeysUnavailable(`OSHIETE_ACCESS_JWKS_FILE を読めません: ${path.basename(file)}`, { cause: e });
      }
      const keys = parseJwks(json);
      if (keys === undefined)
        throw new AccessKeysUnavailable(`OSHIETE_ACCESS_JWKS_FILE の形式が正しくありません: ${path.basename(file)}`);
      return keys;
    },
  };
}

/** 書き方の文書（MCP）。Worker はビルド時に埋め込むが、手元では、置き場から読む。どちらかがなければ、なし */
function guidesOf(opts: HostDevOptions): Guides | undefined {
  const dir = opts.guidesDir ?? path.join(path.resolve(opts.publicDir), '..', '..', 'references');
  try {
    return {
      schema: fs.readFileSync(path.join(dir, 'schema.md'), 'utf8'),
      design: fs.readFileSync(path.join(dir, 'design-guide.md'), 'utf8'),
    };
  } catch (e) {
    // 置き場がない（skill の外で動かしている）：MCP の文書は、使えないとして扱う。ほかの失敗は、隠さない
    if (errnoOf(e) === 'ENOENT') return undefined;
    throw e;
  }
}

/** 接続元（Node の ソケット）。Workers の `cf-connecting-ip` に当たる */
function remoteAddressOf(env: unknown): string {
  if (typeof env === 'object' && env !== null && 'incoming' in env) {
    const { incoming } = env;
    if (incoming instanceof http.IncomingMessage) return incoming.socket.remoteAddress ?? 'unknown';
  }
  return 'unknown';
}

export async function startHostDev(opts: HostDevOptions): Promise<RunningHostDev> {
  fs.mkdirSync(opts.dir, { recursive: true });
  const repo = new FileHostRepository(opts.dir);
  const clock = { now: () => new Date().toISOString() };
  const app = createHostApp({
    repo,
    // 共同回答の部屋は、メモリだけ（再起動で消える。回答は、`repo` に書き写してあるので、残る）
    rooms: new InMemoryRoomPort({ repo, clock }),
    clock,
    random: webRandom,
    assets: fileAssets(opts.publicDir),
    secrets: { admins: opts.admins, sessionSecret: sessionSecretOf(opts) },
    adminAuth: adminAuthSetting({ auth: opts.auth, team: opts.accessTeam, aud: opts.accessAud, admins: opts.admins }),
    accessKeys:
      opts.accessJwksFile === undefined
        ? createAccessKeys({ nowMs: () => Date.now() })
        : fileAccessKeys(opts.accessJwksFile),
    guides: guidesOf(opts),
    version: EMBEDDED_VERSION,
    clientIp: (_req, env) => remoteAddressOf(env),
  });
  const server = http.createServer(getRequestListener((req, env) => app.fetch(req, env)));
  const { promise: listening, resolve, reject } = Promise.withResolvers<void>();
  server.once('error', reject);
  server.listen(opts.port, '127.0.0.1', () => resolve());
  await listening;
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('待ち受けのポートを取得できません');
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => {
      const closed = Promise.withResolvers<void>();
      server.close(() => closed.resolve());
      server.closeAllConnections();
      return closed.promise;
    },
  };
}

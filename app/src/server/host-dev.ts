// ホスト型を Node で動かす（`oshiete host dev`・テスト）：同じ Hono のアプリ（host/app.ts）を、127.0.0.1 で待ち受ける。
// 保存は、ファイル（`FileHostRepository`）。共同回答の部屋は、メモリ（shared のインメモリの部屋。Workers の Durable Object と、同じ規則）。静的アセット（app.html・admin.html・admin.js・mermaid.min.js）は、`publicDir` から読む。
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { createHostApp } from '../host/app';
import type { HostAssets } from '../host/deps';
import { InMemoryRoomPort, webRandom } from '../shared';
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
  /** app.html・admin.html・admin.js・mermaid.min.js の置き場 */
  readonly publicDir: string;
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

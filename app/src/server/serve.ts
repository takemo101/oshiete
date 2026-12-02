// サーバーの起動と終了：127.0.0.1 で待ち受ける（Hono の app.ts を、Node の HTTP サーバーに載せる）。
// ポートは、`<root>` から決まった番号から（使われていれば、次の番号・最後は空きポート）。合言葉は、起動のたびに作る。
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { getRequestListener } from '@hono/node-server';
import type { Clock } from '../shared';
import { createApp } from './app';
import { FileSessionLock, FileSessionRepository } from './file-repository';
import { ensureBase } from './files';
import { ScreenHub } from './hub';
import { listenFirstFree, portCandidates } from './port';
import { removeServerInfoIf, writeServerInfo } from './server-info';

export interface RunningServer {
  readonly server: http.Server;
  readonly port: number;
  readonly token: string;
  readonly hub: ScreenHub;
  readonly sessions: FileSessionRepository;
  /** 待ち受けを止める（SSE の接続も切る） */
  close(): Promise<void>;
}

export interface StartOptions {
  readonly root: string;
  /** 画面（app.html）・mermaid.min.js の置き場 */
  readonly publicDir: string;
  readonly clock?: Clock;
  readonly pingMs?: number;
}

export const systemClock: Clock = { now: () => new Date().toISOString() };

/**
 * サーバーを起こして、待ち受けを始める。ポートは、待ち受けが始まってから分かる（Host・Origin の検査と Cookie の名前に使うので、そのあとで、アプリを作る）。
 * 先にポートだけ取って閉じる方法は、閉じてから開くまでの間に、ほかのプロセスに取られうるので、使わない。
 */
export async function startServer(opts: StartOptions): Promise<RunningServer> {
  ensureBase(opts.root);
  const token = crypto.randomBytes(24).toString('hex');
  const server = http.createServer();
  const port = await listenFirstFree(server, portCandidates(fs.realpathSync.native(opts.root)));
  const sessions = new FileSessionRepository(opts.root);
  const hub = new ScreenHub();
  const app = createApp({
    sessions,
    lock: new FileSessionLock(opts.root),
    clock: opts.clock ?? systemClock,
    hub,
    token,
    port,
    publicDir: opts.publicDir,
    pingMs: opts.pingMs,
  });
  // 待ち受けが始まった、同じ回（await の続き）のうちに取りつける（要求は、このあとにしか来ない）
  const listener = getRequestListener((req, env) => app.fetch(req, env));
  server.on('request', (incoming, outgoing) => {
    // node-server は、Host から URL を組み、おかしな Host を 400 で断る。Host の検査は app が行う（403）ので、URL は、自分の待ち受け先にそろえる
    try {
      const u = new URL(incoming.url ?? '/', 'http://localhost');
      incoming.url = `http://127.0.0.1:${port}${u.pathname}${u.search}`;
    } catch {
      outgoing.writeHead(400).end();
      return;
    }
    void listener(incoming, outgoing);
  });
  return {
    server,
    port,
    token,
    hub,
    sessions,
    close: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      server.close(() => resolve());
      server.closeAllConnections();
      return promise;
    },
  };
}

/**
 * `oshiete serve --root <dir>`（内部コマンド）：サーバーを起こして、情報（.server.json）を書き、止められるまで動く。
 * 返ったあとも、待ち受けの接続が、プロセスを生かす。SIGTERM・SIGINT で、自分の .server.json を消して終わる。
 */
export async function runServer(opts: StartOptions): Promise<RunningServer> {
  const running = await startServer(opts);
  writeServerInfo(opts.root, {
    pid: process.pid,
    port: running.port,
    token: running.token,
    root: opts.root,
    startedAt: new Date().toISOString(),
  });
  const shutdown = (): void => {
    removeServerInfoIf(opts.root, process.pid);
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return running;
}

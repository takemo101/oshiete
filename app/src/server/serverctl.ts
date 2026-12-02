// サーバーを動かす側（CLI）：起動・再利用・疎通の確認・停止・画面への通知。
// 動いているサーバーの情報は、`<root>/.oshiete/.server.json`（{pid, port, token, root, startedAt}。合言葉を含むので、0600）。
import cp from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Notifier, ScreenEvent, SessionId } from '../shared';
import { ensureBase, errnoOf, serverLogFile } from './files';
import { readServerInfo, removeServerInfo, type ServerInfo } from './server-info';

/** サーバーの起こし方：`<command> <args...> serve --root <root>` */
export interface Launcher {
  readonly command: string;
  readonly args: readonly string[];
}

/** CLI が、サーバーを扱う口（テストは、別の実装に差し替える） */
export interface ServerControl {
  /** 動いているサーバー（なければ undefined）。プロセスが生きていて、合言葉で疎通できること */
  running(root: string): Promise<ServerInfo | undefined>;
  /** 動いていなければ、バックグラウンドで起こす。動いていれば、そのまま使う */
  ensure(root: string): Promise<ServerInfo>;
  /** 止める。止めたか（動いていなければ false） */
  stop(root: string): boolean;
  /** 画面へ知らせる Notifier（サーバーが動いていなければ、false を返す） */
  notifier(root: string): Notifier;
}

/** そのプロセスが動いているか（シグナル 0 は、送らず、確かめるだけ。EPERM は、別のユーザーのプロセスが動いている） */
export function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errnoOf(e) === 'EPERM';
  }
}

export interface Reply {
  readonly status: number;
  readonly json: unknown;
}

/** サーバーへ、合言葉つきでリクエストする */
export function request(
  info: ServerInfo,
  method: string,
  urlPath: string,
  body?: unknown,
  timeout = 3000,
): Promise<Reply> {
  const { promise, resolve, reject } = Promise.withResolvers<Reply>();
  const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const headers: Record<string, string | number> = { 'x-oshiete-token': info.token };
  if (data) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = data.length;
  }
  const req = http.request({ host: '127.0.0.1', port: info.port, path: urlPath, method, headers, timeout }, (res) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => {
      let json: unknown = null;
      try {
        json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        // JSON でない応答は、json なし
      }
      resolve({ status: res.statusCode ?? 0, json });
    });
  });
  req.on('error', reject);
  req.on('timeout', () => req.destroy(new Error('サーバーが応答しません')));
  req.end(data);
  return promise;
}

async function ping(info: ServerInfo): Promise<boolean> {
  try {
    return (await request(info, 'GET', '/api/ping', undefined, 1000)).status === 200;
  } catch {
    return false;
  }
}

/** 動いているサーバーの情報（なければ undefined） */
export async function runningServer(root: string): Promise<ServerInfo | undefined> {
  const info = readServerInfo(root);
  return info && isAlive(info.pid) && (await ping(info)) ? info : undefined;
}

/** サーバーが動いていなければ、バックグラウンドで起こす。動いていれば、そのまま使う */
export async function ensureServer(root: string, launcher: Launcher): Promise<ServerInfo> {
  ensureBase(root);
  const cur = await runningServer(root);
  if (cur) return cur;
  removeServerInfo(root);
  const logFile = serverLogFile(root);
  const log = fs.openSync(logFile, 'a');
  try {
    const child = cp.spawn(launcher.command, [...launcher.args, 'serve', '--root', root], {
      detached: true,
      stdio: ['ignore', log, log],
      env: process.env,
    });
    child.unref();
  } finally {
    fs.closeSync(log);
  }
  for (let i = 0; i < 60; i++) {
    await sleep(100);
    const info = readServerInfo(root);
    if (info && (await ping(info))) return info;
  }
  throw new Error(`サーバーを起動できませんでした。${logFile} を確認してください`);
}

/** サーバーを止める。止めたか（動いていなければ false） */
export function stopServer(root: string): boolean {
  const info = readServerInfo(root);
  let stopped = false;
  if (info && isAlive(info.pid)) {
    try {
      process.kill(info.pid, 'SIGTERM');
      stopped = true;
    } catch (e) {
      // 止めようとした瞬間に終わっていた（ESRCH）のは、よい。止められない（EPERM など）ときは、情報を消さずに伝える
      if (errnoOf(e) !== 'ESRCH') throw e;
    }
  }
  removeServerInfo(root);
  return stopped;
}

/** CLI → サーバーの知らせ（`POST notify`）。サーバーが動いていなければ false（ファイルは書き込み済み。画面は、開いたときに読む） */
export class HttpNotifier implements Notifier {
  constructor(private readonly root: string) {}

  async notify(id: SessionId, events: readonly ScreenEvent[]): Promise<boolean> {
    const info = await runningServer(this.root);
    if (!info) return false;
    try {
      return (await request(info, 'POST', `/api/s/${id}/notify`, { events })).status === 200;
    } catch {
      return false;
    }
  }
}

/** セッションの URL（合言葉つき） */
export const sessionUrl = (info: ServerInfo, id: string): string =>
  `http://127.0.0.1:${info.port}/s/${id}?t=${info.token}`;

/** 別のプロセスとして起こすサーバー（本物） */
export function processServerControl(launcher: Launcher): ServerControl {
  return {
    running: runningServer,
    ensure: (root) => ensureServer(root, launcher),
    stop: stopServer,
    notifier: (root) => new HttpNotifier(root),
  };
}

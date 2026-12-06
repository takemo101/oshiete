// CLI のテストの共通の道具：コマンドを、同じプロセスの中で動かす（`runCli`）。サーバーは、同じプロセスの Hono（本物の HTTP）。
import fs from 'node:fs';
import path from 'node:path';
import type { CliContext, CliResult, UrlOpener } from '../../src/cli/context';
import { runCli } from '../../src/cli/run';
import { type RunningServer, startServer } from '../../src/server/serve';
import { removeServerInfo, type ServerInfo, writeServerInfo } from '../../src/server/server-info';
import { HttpNotifier, runningServer, type ServerControl } from '../../src/server/serverctl';
import { StepClock } from '../support/fakes';
import { type FakeHost, fakeHost, makeHostTemplate } from '../support/host-fakes';
import { makePublicDir } from '../support/public-dir';
import { rmTmp, tmpDir } from '../support/tmp';

/** サーバーを、同じプロセスの中で起こす ServerControl（`.server.json` は、本物と同じ形で書く） */
export class InProcessServerControl implements ServerControl {
  private readonly servers = new Map<string, RunningServer>();

  constructor(private readonly publicDir: string) {}

  running(root: string): Promise<ServerInfo | undefined> {
    return runningServer(root);
  }

  async ensure(root: string): Promise<ServerInfo> {
    const cur = await runningServer(root);
    if (cur) return cur;
    const server = await startServer({ root, publicDir: this.publicDir, pingMs: 50 });
    this.servers.set(root, server);
    const info = { pid: process.pid, port: server.port, token: server.token };
    writeServerInfo(root, { ...info, root, startedAt: new Date().toISOString() });
    return info;
  }

  stop(root: string): boolean {
    const server = this.servers.get(root);
    if (!server) return false;
    this.servers.delete(root);
    void server.close();
    removeServerInfo(root);
    return true;
  }

  notifier(root: string): HttpNotifier {
    return new HttpNotifier(root);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.servers.values()].map((s) => s.close()));
    this.servers.clear();
  }
}

export class RecordingOpener implements UrlOpener {
  readonly urls: string[] = [];
  /** open が返す値（false: ブラウザを開けなかった） */
  spawns = true;

  async open(url: string): Promise<boolean> {
    this.urls.push(url);
    return this.spawns;
  }
}

export interface Run extends CliResult {
  /** `watch` が出した行（標準出力へ書いた 1 行ずつ） */
  readonly lines: readonly string[];
  /** `watch` の診断（標準エラーへ書いたもの） */
  readonly diags: readonly string[];
  /** 標準出力を JSON として読んだもの（読めなければ null） */
  readonly json: unknown;
  /** JSON の中の値を、`errors.0`・`appended.ids` のような道で取り出す（なければ undefined） */
  get(dotPath: string): unknown;
}

/** `a.b.0.c` の道で、JSON の値をたどる */
export function at(value: unknown, dotPath: string): unknown {
  let cur: unknown = value;
  for (const key of dotPath.split('.').filter(Boolean)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = Array.isArray(cur) ? cur[Number(key)] : Reflect.get(cur, key);
  }
  return cur;
}

export interface Workspace {
  readonly dir: string;
  readonly publicDir: string;
  readonly server: InProcessServerControl;
  readonly opener: RecordingOpener;
  /** ホスト型の偽物（管理者 API・wrangler・環境変数） */
  readonly host: FakeHost;
  /** 作業ディレクトリ（テストごとに、別） */
  work(): string;
  /** `lines` を渡すと、`watch` が出した行が、動いている間も、その配列に入る */
  run(argv: readonly string[], opts?: { input?: string; cwd?: string; lines?: string[] }): Promise<Run>;
  cleanup(): Promise<void>;
}

/** 一時ディレクトリ・偽の public/・同じプロセスのサーバーを持つ、作業場 */
export function workspace(): Workspace {
  const dir = tmpDir();
  const publicDir = makePublicDir(path.join(dir, 'public'));
  const server = new InProcessServerControl(publicDir);
  const opener = new RecordingOpener();
  const host = fakeHost(makeHostTemplate(path.join(dir, 'host')));
  let seq = 0;
  const work = (): string => {
    const d = path.join(dir, `w${++seq}`);
    fs.mkdirSync(d, { recursive: true });
    return d;
  };
  const run = async (
    argv: readonly string[],
    opts: { input?: string; cwd?: string; lines?: string[] } = {},
  ): Promise<Run> => {
    const lines = opts.lines ?? [];
    const diags: string[] = [];
    const ctx: CliContext = {
      cwd: opts.cwd ?? dir,
      stdin: async () => {
        if (opts.input === undefined) throw new Error('標準入力で渡してください（ヒアドキュメントか、リダイレクトで）');
        return opts.input;
      },
      clock: new StepClock(Date.now()),
      server,
      opener,
      publicDir,
      serve: async () => undefined,
      sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
      color: { stdout: false, stderr: false },
      host: host.env,
      lines: {
        begin: () => undefined,
        write: async (line) => {
          lines.push(line);
          return true;
        },
        diag: (message) => {
          diags.push(message);
        },
      },
    };
    const r = await runCli(argv, ctx);
    let json: unknown = null;
    try {
      json = JSON.parse(r.stdout);
    } catch {
      // JSON でない出力（ヘルプ・バージョン）
    }
    return { ...r, json, lines, diags, get: (dotPath) => at(json, dotPath) };
  };
  return {
    dir,
    publicDir,
    server,
    opener,
    host,
    work,
    run,
    async cleanup() {
      await server.closeAll();
      rmTmp(dir);
    },
  };
}

export const writeJson = (file: string, value: unknown): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
};

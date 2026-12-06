// oshiete の入口（esbuild で、依存を含めて 1 ファイル `oshiete.js` にバンドルする。`node oshiete.js`）。
// ここだけが、実際のプロセス（標準入出力・環境変数・時計・ブラウザ・サーバーの子プロセス）に触る。
import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startHostDev } from '../server/host-dev';
import { runServer, systemClock } from '../server/serve';
import { processServerControl } from '../server/serverctl';
import { spawnRunner } from './commands/host/spawn-runner';
import type { CliContext, LineSink, UrlOpener } from './context';
import { runCli } from './run';

/** 画面（app.html）・mermaid.min.js の場所：バンドル（oshiete.js）の横の public/。`OSHIETE_PUBLIC_DIR` で差し替えられる（テスト用） */
const publicDir = (): string =>
  process.env.OSHIETE_PUBLIC_DIR ? path.resolve(process.env.OSHIETE_PUBLIC_DIR) : path.join(__dirname, 'public');

/** ホスト型の部品（worker.js・schema.sql・public/・wrangler のひな形）の場所：バンドルの横の host/。`OSHIETE_HOST_DIR` で差し替えられる（テスト用） */
const hostTemplateDir = (): string =>
  process.env.OSHIETE_HOST_DIR ? path.resolve(process.env.OSHIETE_HOST_DIR) : path.join(__dirname, 'host');

/** Ctrl-C（SIGINT）・SIGTERM が来るまで待つ（`host dev`） */
function untilInterrupted(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  process.once('SIGINT', () => resolve());
  process.once('SIGTERM', () => resolve());
  return promise;
}

const browserOpener: UrlOpener = {
  open(url) {
    const cmd =
      process.platform === 'darwin'
        ? ['open', url]
        : process.platform === 'win32'
          ? ['cmd', '/c', 'start', '', url]
          : ['xdg-open', url];
    const { promise, resolve } = Promise.withResolvers<boolean>();
    try {
      cp.spawn(cmd[0] ?? 'open', cmd.slice(1), { detached: true, stdio: 'ignore' })
        .on('spawn', () => resolve(true))
        .on('error', () => resolve(false))
        .unref();
    } catch {
      resolve(false);
    }
    return promise;
  },
};

/**
 * 標準入力を、最後まで読む。`fs.readFileSync(0)` は、パイプがノンブロッキングのとき `EAGAIN` で失敗するので、使わない。
 * バイトのまま集めてから、1 度だけ UTF-8 にする（チャンクの境目で、日本語が割れない）。
 */
async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) throw new Error('標準入力で渡してください（ヒアドキュメントか、リダイレクトで）');
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString('utf8');
}

/** 標準出力が、パイプ（ソケット）か。ファイル・端末へ向けて起動した（そのまま残したい）ときは、親が変わっても、終わらない */
function stdoutIsPipe(): boolean {
  try {
    const s = fs.fstatSync(1);
    return s.isFIFO() || s.isSocket();
  } catch {
    return false; // 標準出力が閉じている：最初の書き込みの失敗で、終わる
  }
}

/**
 * 親（出力を読む側）が死んだら、終わる。出力が空いている間は、書き込みの失敗（EPIPE）に気づけないので、親が変わったこと（init に引き取られる）で知る。
 * タイマーは unref（これだけでは、プロセスを生かさない）
 */
function exitWhenParentDies(diag: (message: string) => void): void {
  if (!stdoutIsPipe()) return;
  const parent = process.ppid;
  setInterval(() => {
    if (process.ppid === parent) return;
    diag('親のプロセスが終了したので、終了します');
    process.exit(0);
  }, 1000).unref();
}

/** 読み手が閉じた（書けない）ことを表す、書き込みの失敗 */
const isReaderGone = (err: NodeJS.ErrnoException): boolean => err.code === 'EPIPE' || err.code === 'ECONNRESET';

/** `watch` の出力先：標準出力へ行を書く・診断は標準エラーへ */
const processLines: LineSink = {
  begin() {
    // 書けなかったことは、write の結果で知る。拾わないと、EPIPE で、プロセスが落ちる
    process.stdout.on('error', () => undefined);
    process.stderr.on('error', () => undefined);
    exitWhenParentDies(processLines.diag);
  },
  write(line) {
    const { promise, resolve, reject } = Promise.withResolvers<boolean>();
    process.stdout.write(`${line}\n`, (err) => {
      if (!err) resolve(true);
      else if (isReaderGone(err)) resolve(false);
      else reject(err);
    });
    return promise;
  },
  diag(message) {
    process.stderr.write(`oshiete watch: ${message}\n`);
  },
};

/** 色（ANSI）は、端末への出力で、かつ NO_COLOR（空でない）がないときだけ */
const wantsColor = (stream: NodeJS.WriteStream): boolean => !!stream.isTTY && !process.env.NO_COLOR;

async function main(): Promise<void> {
  const dir = publicDir();
  const ctx: CliContext = {
    cwd: process.cwd(),
    stdin: readStdin,
    clock: systemClock,
    // サーバーは、このファイル（oshiete.js）を `serve` で、別のプロセスとして起こす
    server: processServerControl({ command: process.execPath, args: [fs.realpathSync(process.argv[1] ?? __filename)] }),
    opener: browserOpener,
    publicDir: dir,
    serve: async (root) => {
      await runServer({ root, publicDir: dir });
    },
    sleep,
    color: { stdout: wantsColor(process.stdout), stderr: wantsColor(process.stderr) },
    lines: processLines,
    host: {
      templateDir: hostTemplateDir(),
      fetch: globalThis.fetch,
      runner: spawnRunner,
      env: (name) => process.env[name],
      randomHex: (bytes) => crypto.randomBytes(bytes).toString('hex'),
      startDev: startHostDev,
      interrupted: untilInterrupted,
    },
  };
  const result = await runCli(process.argv.slice(2), ctx);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.code;
}

void main();

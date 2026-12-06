// コマンドが使うもの（ポートの実装・端末・時計）の束と、出力の形。コマンドは、これだけを受ける（`process` を直接触らない：テストが、差し替えられる）。
import cp from 'node:child_process';
import path from 'node:path';
import { FileSessionLock, FileSessionRepository } from '../server/file-repository';
import type { ServerControl } from '../server/serverctl';
import { type Clock, fail, parseSurveyId, type Result, type SessionDeps, type SessionId } from '../shared';
import type { Flags } from './args';
import type { HostEnv } from './commands/host/env';

/** ブラウザで URL を開く（開く操作を始められたか。失敗しても URL は出す） */
export interface UrlOpener {
  open(url: string): Promise<boolean>;
}

/** 1 行ずつ出し続けるコマンド（`watch`）の出力先。標準出力へは、読み手が行ごとに読める形（1 行 1 JSON）だけを書く。人が読む診断は、標準エラーへ */
export interface LineSink {
  /** 出し続ける用意をする（出力先が閉じられた・親が終了したことに気づける状態にする。書けなかった失敗を、プロセスの異常終了にしない） */
  begin(): void;
  /** 標準出力へ 1 行（改行を含まない文字）。書けたら true。読み手が閉じていた（EPIPE など）なら false。それ以外の書けない失敗は、例外 */
  write(line: string): Promise<boolean>;
  /** 診断（人が読む）を、標準エラーへ。出せなくても、標準出力の出力は続ける */
  diag(message: string): void;
}

export interface CliContext {
  readonly cwd: string;
  /** 標準入力を、最後まで読む */
  readonly stdin: () => Promise<string>;
  readonly clock: Clock;
  readonly server: ServerControl;
  readonly opener: UrlOpener;
  /** 画面（app.html）・mermaid.min.js の置き場 */
  readonly publicDir: string;
  /** `serve`（内部）：サーバーを起こす。起きたら返る（待ち受けが、プロセスを生かす） */
  readonly serve: (root: string) => Promise<void>;
  readonly sleep: (ms: number) => Promise<void>;
  /** 色（ANSI）を付けてよいか */
  readonly color: { readonly stdout: boolean; readonly stderr: boolean };
  /** 動かし続けて 1 行ずつ出すコマンド（`watch`）の出力先 */
  readonly lines: LineSink;
  /** ホスト型（`host`）が外へ出る口（HTTP・wrangler・環境変数・手元のホスト） */
  readonly host: HostEnv;
}

/** コマンドの結果：出す文字（標準出力・標準エラー）と、終了コード */
export interface CliResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** コマンドの出力：JSON 1 つ（`status` だけ配列）。失敗は `{ok: false, errors[]}` */
export type Output = Readonly<Record<string, unknown>> | readonly unknown[];

/** 想定内の失敗（Error）：`{ok: false, errors[], ...extra}` と、終了コード 1 になる */
export const failure = (errors: readonly string[], extra: Readonly<Record<string, unknown>> = {}): Output => ({
  ok: false,
  errors,
  ...extra,
});

/** プロジェクトのルート：`--root`、なければ git のルート、それも無ければ、現在のディレクトリ */
export function projectRoot(flags: Flags, cwd: string): string {
  if (flags.root) return path.resolve(cwd, flags.root);
  try {
    const top = cp
      .execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    if (top) return top;
  } catch {
    // git がない・git の管理下でない：現在のディレクトリ
  }
  return cwd;
}

export interface CliDeps extends SessionDeps {
  readonly sessions: FileSessionRepository;
}

/** ルートの保存先（ファイル）と、サーバーへの知らせで、ユースケースの依存を組む */
export function depsFor(root: string, ctx: CliContext): CliDeps {
  return {
    sessions: new FileSessionRepository(root),
    lock: new FileSessionLock(root),
    clock: ctx.clock,
    notifier: ctx.server.notifier(root),
  };
}

/** セッション名の引数（パスの組み立てに使うので、厳密に検査する） */
export function sessionArg(value: string | undefined, usage: string): Result<SessionId, string> {
  if (!value) return fail(`セッション名を指定してください（使い方: oshiete ${usage}）`);
  const id = parseSurveyId(value);
  return id.ok ? id : fail(`セッション名が不正です: ${JSON.stringify(value)}（${id.errors.join('、')}）`);
}

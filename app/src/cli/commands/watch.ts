// `watch <session> [--timeout 秒]`：「AI に送る」が押されるたびに、標準出力へ 1 行 1 JSON を出し続ける（`poll` の、続けて待つ版）。
// 何が届いたかは、`poll`・`pull` と同じ `receive`（保存先のファイルが正）。ここは、続けて待つこと（同じものを 2 度出さない・終わる条件）と、行の出力だけ。
// 処理済みにはしない（`apply` を、明示して行う：未処理のものは、`poll`・`pull` にも出続ける）。
import type { Args } from '../args';
import { type CliContext, type CliResult, depsFor, projectRoot, sessionArg } from '../context';
import { POLL_INTERVAL_MS, receive, timeoutOutput, timeoutSecOf } from './inbox';

/**
 * 1 行の JSON（改行を含まない）。`JSON.stringify` は、U+0085・U+2028・U+2029 を、そのまま出す。
 * 行で分ける読み手（`splitlines()` など）が、回答の文字で、行を割らないよう、`\uXXXX` に置く（JSON としては、同じ値）
 */
export function eventLine(event: object): string {
  return JSON.stringify(event).replace(
    /[\u0085\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

const done = (code: number): CliResult => ({ code, stdout: '', stderr: '' });

/**
 * 終了コード：closed・timeout・標準出力が閉じた（読み手が終わった）→ 0。失敗（セッションがない・引数の誤り・読めない）→ 1。
 * 失敗は、標準出力に、1 行の `{"event":"error","ok":false,"errors":[…]}`（行ごとに読む読み手が、事故として受け取れるように）。
 */
export async function watch(args: Args, ctx: CliContext): Promise<CliResult> {
  const out = ctx.lines;
  out.begin();
  const failed = async (errors: readonly string[]): Promise<CliResult> => {
    out.diag(errors.join(' '));
    await out.write(eventLine({ event: 'error', ok: false, errors }));
    return done(1);
  };

  const id = sessionArg(args.pos[0], 'watch <session> [--timeout 秒]');
  if (!id.ok) return failed(id.errors);
  const { sessions } = depsFor(projectRoot(args.flags, ctx.cwd), ctx);
  const timeoutSec = timeoutSecOf(args.flags);
  const deadline = Date.now() + timeoutSec * 1000;
  let lastMark: string | undefined;
  let announced = false;
  for (;;) {
    const received = receive(sessions, id.value, 'watch');
    if (!received.ok) return failed(received.errors);
    if (!announced) {
      out.diag(`${id.value} を待っています（「AI に送る」が押されるたびに、標準出力へ 1 行出します）`);
      announced = true;
    }
    const got = received.value;
    if (got && got.mark !== lastMark) {
      lastMark = got.mark;
      const { status: _status, ...rest } = got.output; // poll の status が、event になる
      if (!(await out.write(eventLine({ event: got.status, ...rest })))) {
        out.diag('標準出力が閉じられたので、終了します');
        return done(0);
      }
      if (got.final) {
        out.diag('セッションが終了したので、終了します');
        return done(0);
      }
    }
    if (Date.now() >= deadline) {
      const { status: _status, ...rest } = timeoutOutput(id.value, timeoutSec, 'watch');
      if (!(await out.write(eventLine({ event: 'timeout', ...rest }))))
        out.diag('標準出力が閉じられたので、終了します');
      else out.diag('timeout を出したので、終了します');
      return done(0);
    }
    await ctx.sleep(Math.min(POLL_INTERVAL_MS, Math.max(1, deadline - Date.now())));
  }
}

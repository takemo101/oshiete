// CLI の振り分け：引数を読み、各コマンドを呼ぶ。出力は、JSON 1 つ（失敗は {ok:false, errors[]} と終了コード 1）。
// `process` を触らない（文字と終了コードを返すだけ）：テストが、そのまま呼べる。実際の端末・プロセスとの接続は main.ts。

import { installJapaneseZodMessages } from '../server/zod-ja';
import { invariant } from '../shared';
import { type Args, parseArgs } from './args';
import { apply } from './commands/apply';
import { build } from './commands/build';
import { check } from './commands/check';
import { collectCommand } from './commands/collect';
import { exportCommand } from './commands/export';
import { followup } from './commands/followup';
import { host } from './commands/host';
import { poll, pull } from './commands/inbox';
import { open } from './commands/open';
import { read } from './commands/read';
import { status, stop } from './commands/status';
import { watch } from './commands/watch';
import { type CliContext, type CliResult, failure, type Output, projectRoot } from './context';
import { type CommandName, infoReply, isCommandName } from './help';

const json = (out: Output): CliResult => ({
  code: !Array.isArray(out) && 'ok' in out && out.ok === false ? 1 : 0,
  stdout: `${JSON.stringify(out, null, 2)}\n`,
  stderr: '',
});

/** 結果の文字を出して、続きを動かし続けるコマンド（serve）の、出力なしの結果 */
const silent: CliResult = { code: 0, stdout: '', stderr: '' };

type Handler = (args: Args, ctx: CliContext) => Promise<CliResult> | CliResult;

/** コマンドの実行（help.ts の COMMAND_NAMES と、同じ名前が、型で揃う） */
const HANDLERS: Record<CommandName, Handler> = {
  check: (a, c) => json(check(a, c)),
  build: (a, c) => json(build(a, c)),
  export: (a, c) => json(exportCommand(a, c)),
  read: (a, c) => json(read(a, c)),
  collect: (a, c) => json(collectCommand(a, c)),
  followup: (a, c) => json(followup(a, c)),
  open: async (a, c) => json(await open(a, c)),
  poll: async (a, c) => json(await poll(a, c)),
  pull: (a, c) => json(pull(a, c)),
  watch: (a, c) => watch(a, c),
  apply: async (a, c) => json(await apply(a, c)),
  status: async (a, c) => json(await status(a, c)),
  stop: (a, c) => json(stop(a, c)),
  host: async (a, c) => {
    const out = await host(a, c);
    return out === undefined ? silent : json(out);
  },
  serve: async (a, c) => {
    await c.serve(projectRoot(a.flags, c.cwd));
    return silent;
  },
};

export async function runCli(argv: readonly string[], ctx: CliContext): Promise<CliResult> {
  installJapaneseZodMessages();
  const parsed = parseArgs(argv);
  if (!parsed.ok) return json(failure(parsed.errors));
  const args = parsed.value;
  const info = infoReply(args, ctx.color);
  if (info) return { code: info.code, stdout: info.stdout ?? '', stderr: info.stderr ?? '' };
  // コマンドには、コマンド名を除いた、位置引数を渡す
  const rest: Args = { pos: args.pos.slice(1), flags: args.flags };
  try {
    const name = args.pos[0];
    invariant(name !== undefined && isCommandName(name), 'infoReply が、未知のコマンドを断っている（ここへは来ない）');
    return await HANDLERS[name](rest, ctx);
  } catch (e) {
    // 想定外の失敗（Fault：保存先が壊れている・書けない・サーバーを起こせない）。理由を、JSON で返す
    return json(failure([e instanceof Error ? e.message : String(e)]));
  }
}

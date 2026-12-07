// `oshiete --help`・`oshiete <コマンド> --help`・`oshiete --version` の文章と、振り分け。
// 副作用がない（何も書かない。出す文字と終了コードを返すだけ）。コマンドの挙動を変えたら、ここ（`help/` のドメインごとのデータ）も直す。
// データ：offline・ai・host（host-invite）・internal。描画：render.ts。
import type { Args } from '../args';
import { isHostSub } from '../commands/host/subs';
import { VERSION } from '../version';
import { COMMANDS, HOST_COMMANDS } from './docs';
import { isCommandName } from './names';
import { commandHelp, topHelp } from './render';

export { COMMAND_NAMES, type CommandName, isCommandName } from './names';
export { topHelp };

export interface Reply {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly code: number;
}

export interface Style {
  readonly stdout: boolean;
  readonly stderr: boolean;
}

const unknown = (name: string, style: Style): Reply => ({
  stderr: `未知のコマンドです: ${name}\n\n${topHelp(style.stderr)}`,
  code: 1,
});

/**
 * ヘルプ・バージョンの要求なら、出す文字と終了コードを返す（そうでなければ undefined：コマンドを実行する）。
 *  - `--help`・`-h`・`help [コマンド]`・引数なし → ヘルプ（標準出力・終了コード 0）。`<コマンド> --help` は、そのコマンドの詳しい説明
 *  - `--version`・`-v`・`version` → `oshiete <package.json の version>`
 *  - 未知のコマンド → 「未知のコマンドです」とヘルプを、標準エラー・終了コード 1
 */
export function infoReply({ pos, flags }: Args, style: Style): Reply | undefined {
  const cmd = pos[0];
  const wantsHelp = flags.help || cmd === 'help' || (cmd === undefined && !flags.version);
  const wantsVersion = flags.version || cmd === 'version';
  if (!wantsHelp && !wantsVersion) return cmd !== undefined && !isCommandName(cmd) ? unknown(cmd, style) : undefined;
  const words = cmd === 'help' ? pos.slice(1) : pos;
  const target = words[0];
  if (target !== undefined && target !== 'help' && target !== 'version' && !isCommandName(target))
    return unknown(target, style);
  if (!wantsHelp) return { stdout: `oshiete ${VERSION}\n`, code: 0 };
  // `host <サブコマンド> --help` は、そのサブコマンドの説明
  const sub = target === 'host' && isHostSub(words[1]) ? words[1] : undefined;
  const doc = sub ? HOST_COMMANDS.find((c) => c.name === `host ${sub}`) : COMMANDS.find((c) => c.name === target);
  return { stdout: doc ? commandHelp(doc, style.stdout) : topHelp(style.stdout), code: 0 };
}

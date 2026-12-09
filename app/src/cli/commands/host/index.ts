// `oshiete host <サブコマンド>`：ホスト型（Cloudflare Workers）。サブコマンドの対応表は、`HOST_SUBS` と型で揃う（足したら、ここも足さないと、型エラー）。
import type { Args } from '../../args';
import { type CliContext, failure, type Output } from '../../context';
import { deploy } from './deploy';
import { destroy } from './destroy';
import { dev } from './dev';
import { hostExport } from './export';
import { hostImport } from './import';
import { init } from './init';
import { invite } from './invite';
import { key } from './key';
import { publish } from './publish';
import { pull } from './pull';
import { close, hide, open, password } from './state';
import { status } from './status';
import { HOST_SUBS, type HostSub, isHostSub } from './subs';

/** 出力する JSON。`undefined` は、出すものがない（`dev` は、動いている間に、1 行出して、止まったら終わる） */
type Handler = (args: Args, ctx: CliContext) => Promise<Output | undefined> | Output;

const HANDLERS: Record<HostSub, Handler> = {
  init,
  deploy,
  dev,
  publish,
  status,
  pull,
  export: hostExport,
  import: hostImport,
  close,
  hide,
  open,
  password,
  invite,
  key,
  destroy,
};

export async function host(args: Args, ctx: CliContext): Promise<Output | undefined> {
  const sub = args.pos[0];
  if (!isHostSub(sub))
    return failure([
      sub === undefined ? 'サブコマンドを指定してください' : `未知のサブコマンドです: ${sub}`,
      `使えるもの: ${HOST_SUBS.join('・')}（oshiete host --help で、使い方を確かめてください）`,
    ]);
  return HANDLERS[sub]({ pos: args.pos.slice(1), flags: args.flags }, ctx);
}

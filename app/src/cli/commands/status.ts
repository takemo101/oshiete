// `status [session]`：セッションの状態（未処理の送信・進み具合・URL）。`stop`：サーバーを止める。

import { sessionUrl } from '../../server/serverctl';
import { describeError, summaryOf } from '../../shared';
import type { Args } from '../args';
import { type CliContext, depsFor, failure, type Output, projectRoot, sessionArg } from '../context';

export async function status(args: Args, ctx: CliContext): Promise<Output> {
  const root = projectRoot(args.flags, ctx.cwd);
  const { sessions } = depsFor(root, ctx);
  const ids = args.pos[0] === undefined ? sessions.list() : undefined;
  const one = args.pos[0] === undefined ? undefined : sessionArg(args.pos[0], 'status [session]');
  if (one && !one.ok) return failure(one.errors);
  const info = await ctx.server.running(root);
  const items = [];
  for (const id of ids ?? (one?.ok ? [one.value] : [])) {
    const session = sessions.findById(id);
    if (session === undefined) return failure(describeError({ kind: 'not-found', session: id }));
    items.push({ ...summaryOf(session), ...(info ? { url: sessionUrl(info, id) } : {}) });
  }
  return items;
}

/** サーバーを止める（保存先は、消えない） */
export function stop(args: Args, ctx: CliContext): Output {
  return { ok: true, stopped: ctx.server.stop(projectRoot(args.flags, ctx.cwd)) };
}

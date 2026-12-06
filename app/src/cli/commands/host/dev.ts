// `host dev [--port N]`：Node で、同じアプリを手元で動かす（保存は `.oshiete/host-dev/` のファイル）。Ctrl-C で止まる。
import path from 'node:path';
import { oshieteDir } from '../../../server/files';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, projectRoot } from '../../context';
import { parseAdmins } from './admins';

const DEFAULT_PORT = 8787;

export async function dev(args: Args, ctx: CliContext): Promise<Output | undefined> {
  const root = projectRoot(args.flags, ctx.cwd);
  const port = args.flags.port === undefined ? DEFAULT_PORT : Number(args.flags.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    return failure([`--port は、0〜65535 の整数で指定してください: ${JSON.stringify(args.flags.port)}`]);
  const raw = ctx.host.env('OSHIETE_ADMINS');
  if (raw === undefined || raw.trim() === '')
    return failure([
      '管理者を、環境変数 OSHIETE_ADMINS に入れてください（1 行に 1 人：ユーザー名:パスワード）。例: OSHIETE_ADMINS=admin:secret oshiete host dev',
    ]);
  const admins = parseAdmins(raw);
  if (!admins.ok) return failure(admins.errors.map((e) => `OSHIETE_ADMINS: ${e}`));

  const server = await ctx.host.startDev({
    port,
    dir: path.join(oshieteDir(root), 'host-dev'),
    admins: admins.value.text,
    sessionSecret: ctx.host.env('OSHIETE_SESSION_SECRET') || undefined,
    publicDir: path.join(ctx.host.templateDir, 'public'),
  });
  ctx.lines.begin();
  await ctx.lines.write(
    JSON.stringify({
      ok: true,
      url: server.url,
      adminUrl: `${server.url}/admin`,
      user: admins.value.firstUser,
      note: '管理画面・管理者 API は Basic 認証（OSHIETE_ADMINS のユーザー名とパスワード）です。Ctrl-C で止まります',
      next: `OSHIETE_HOST_PASSWORD=… oshiete host publish survey.json --share distribute --url ${server.url} --user ${admins.value.firstUser}`,
    }),
  );
  await ctx.host.interrupted();
  await server.close();
  return undefined;
}

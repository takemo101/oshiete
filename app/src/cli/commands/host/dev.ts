// `host dev [--port N]`（認証は、環境変数 OSHIETE_AUTH・OSHIETE_ACCESS_*）：Node で、同じアプリを手元で動かす（保存は `.oshiete/host-dev/` のファイル）。Ctrl-C で止まる。
import path from 'node:path';
import { oshieteDir } from '../../../server/files';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, projectRoot } from '../../context';
import { parseAdmins } from './admins';
import { type AuthMode, parseAuthMode } from './auth';

const DEFAULT_PORT = 8787;

export async function dev(args: Args, ctx: CliContext): Promise<Output | undefined> {
  const root = projectRoot(args.flags, ctx.cwd);
  const port = args.flags.port === undefined ? DEFAULT_PORT : Number(args.flags.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    return failure([`--port は、0〜65535 の整数で指定してください: ${JSON.stringify(args.flags.port)}`]);
  const authText = ctx.host.env('OSHIETE_AUTH');
  const authMode = authText === undefined || authText === '' ? undefined : parseAuthMode(authText);
  if (authMode && !authMode.ok) return failure(authMode.errors.map((e) => `OSHIETE_AUTH: ${e}`));
  const auth: AuthMode = authMode?.value ?? 'basic';
  const raw = ctx.host.env('OSHIETE_ADMINS');
  if (raw === undefined || raw.trim() === '')
    return failure([
      auth === 'access'
        ? '管理者を、環境変数 OSHIETE_ADMINS に入れてください（1 行に 1 つ：メールアドレス、または token:<クライアント ID>）。例: OSHIETE_AUTH=access OSHIETE_ADMINS=me@example.com oshiete host dev'
        : '管理者を、環境変数 OSHIETE_ADMINS に入れてください（1 行に 1 人：ユーザー名:パスワード）。例: OSHIETE_ADMINS=admin:secret oshiete host dev',
    ]);
  const admins = parseAdmins(raw, auth);
  if (!admins.ok) return failure(admins.errors.map((e) => `OSHIETE_ADMINS: ${e}`));

  const server = await ctx.host.startDev({
    port,
    dir: path.join(oshieteDir(root), 'host-dev'),
    admins: admins.value.text,
    sessionSecret: ctx.host.env('OSHIETE_SESSION_SECRET') || undefined,
    publicDir: path.join(ctx.host.templateDir, 'public'),
    // 認証の設定は、検査せずに、そのまま渡す（足りなければ、管理者の経路が 503 になる）。JWKS のファイルは、手元の試し用
    auth,
    accessTeam: ctx.host.env('OSHIETE_ACCESS_TEAM') || undefined,
    accessAud: ctx.host.env('OSHIETE_ACCESS_AUD') || undefined,
    accessJwksFile: ctx.host.env('OSHIETE_ACCESS_JWKS_FILE') || undefined,
  });
  ctx.lines.begin();
  await ctx.lines.write(
    JSON.stringify({
      ok: true,
      url: server.url,
      adminUrl: `${server.url}/admin`,
      auth,
      ...(auth === 'access'
        ? {
            note: '管理画面・管理者 API は、Cloudflare Access の JWT（ヘッダー Cf-Access-Jwt-Assertion か Cookie CF_Authorization）を、OSHIETE_ACCESS_TEAM・OSHIETE_ACCESS_AUD・OSHIETE_ACCESS_JWKS_FILE（手元の試し用の公開鍵）で検証します。OSHIETE_ADMINS は、メールアドレス・token:<クライアント ID> です。Ctrl-C で止まります',
          }
        : {
            user: admins.value.firstUser,
            note: '管理画面・管理者 API は Basic 認証（OSHIETE_ADMINS のユーザー名とパスワード）です。Ctrl-C で止まります',
            next: `OSHIETE_HOST_PASSWORD=… oshiete host publish survey.json --share distribute --url ${server.url} --user ${admins.value.firstUser}`,
          }),
    }),
  );
  await ctx.host.interrupted();
  await server.close();
  return undefined;
}

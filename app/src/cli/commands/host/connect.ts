// 管理者 API につなぐ設定を決める：URL・ユーザー・認証の方式は `--url`・`--user`・`--auth`、なければ `.oshiete/host.json`。
// 秘密（basic：パスワード／access：サービストークンの ID と Secret）は、環境変数だけ。

import { fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, projectRoot } from '../../context';
import { ACCESS_CLIENT_ID_ENV, ACCESS_CLIENT_SECRET_ENV, type AuthMode, parseAuthMode } from './auth';
import { type HostCredentials, HttpHostClient } from './client';
import { normalizeBaseUrl, readHostConfig } from './config';

export const PASSWORD_ENV = 'OSHIETE_HOST_PASSWORD';

export interface Connection {
  readonly root: string;
  readonly client: HttpHostClient;
}

/** basic：ユーザー名（--user・host.json）とパスワード（環境変数）。errors に、足りないものを全部入れる */
function basicCredentials(ctx: CliContext, user: string | undefined): Result<HostCredentials, string> {
  const errors: string[] = [];
  const password = ctx.host.env(PASSWORD_ENV);
  if (!user)
    errors.push(
      '管理者のユーザー名がありません。--user <名前> を付けてください（.oshiete/host.json の user にも書けます）',
    );
  else if (user.includes(':')) errors.push('ユーザー名に、: は使えません');
  if (!password)
    errors.push(
      `管理者のパスワードを、環境変数 ${PASSWORD_ENV} に入れてください（保存しません）。例: ${PASSWORD_ENV}=… oshiete host status`,
    );
  if (errors.length > 0 || !user || !password) return fail(...errors);
  return ok({ kind: 'basic', user, password });
}

/** access：Access のサービストークンの ID と Secret（環境変数） */
function accessCredentials(ctx: CliContext): Result<HostCredentials, string> {
  const clientId = ctx.host.env(ACCESS_CLIENT_ID_ENV)?.trim();
  const clientSecret = ctx.host.env(ACCESS_CLIENT_SECRET_ENV)?.trim();
  const missing = [...(clientId ? [] : [ACCESS_CLIENT_ID_ENV]), ...(clientSecret ? [] : [ACCESS_CLIENT_SECRET_ENV])];
  if (!clientId || !clientSecret)
    return fail(
      `Cloudflare Access のサービストークンを、環境変数 ${missing.join('・')} に入れてください（保存しません）。Zero Trust の Service Tokens で作った Client ID と Client Secret です。例: ${ACCESS_CLIENT_ID_ENV}=… ${ACCESS_CLIENT_SECRET_ENV}=… oshiete host status`,
    );
  return ok({ kind: 'access', clientId, clientSecret });
}

export function connect(args: Args, ctx: CliContext): Result<Connection, string> {
  const root = projectRoot(args.flags, ctx.cwd);
  const config = readHostConfig(root);
  if (!config.ok) return config;
  const errors: string[] = [];
  let auth: AuthMode = config.value.auth ?? 'basic';
  if (args.flags.auth !== undefined) {
    const given = parseAuthMode(args.flags.auth);
    if (given.ok) auth = given.value;
    else errors.push(...given.errors);
  }
  const rawUrl = args.flags.url ?? config.value.url;
  let baseUrl = '';
  if (!rawUrl)
    errors.push('ホストの URL がありません。--url <URL> を付けるか、oshiete host deploy で、デプロイしてください');
  else {
    const url = normalizeBaseUrl(rawUrl);
    if (url.ok) baseUrl = url.value;
    else errors.push(...url.errors);
  }
  const credentials =
    auth === 'access' ? accessCredentials(ctx) : basicCredentials(ctx, args.flags.user ?? config.value.user);
  if (!credentials.ok) errors.push(...credentials.errors);
  if (errors.length > 0 || !credentials.ok) return fail(...errors);
  return ok({ root, client: new HttpHostClient({ baseUrl, credentials: credentials.value, fetch: ctx.host.fetch }) });
}

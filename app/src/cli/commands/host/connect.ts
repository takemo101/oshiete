// 管理者 API につなぐ設定を決める：URL・ユーザーは `--url`・`--user`、なければ `.oshiete/host.json`。パスワードは、環境変数だけ。

import { fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, projectRoot } from '../../context';
import { HttpHostClient } from './client';
import { normalizeBaseUrl, readHostConfig } from './config';

export const PASSWORD_ENV = 'OSHIETE_HOST_PASSWORD';

export interface Connection {
  readonly root: string;
  readonly client: HttpHostClient;
}

export function connect(args: Args, ctx: CliContext): Result<Connection, string> {
  const root = projectRoot(args.flags, ctx.cwd);
  const config = readHostConfig(root);
  if (!config.ok) return config;
  const errors: string[] = [];
  const rawUrl = args.flags.url ?? config.value.url;
  const user = args.flags.user ?? config.value.user;
  const password = ctx.host.env(PASSWORD_ENV);
  let baseUrl = '';
  if (!rawUrl)
    errors.push('ホストの URL がありません。--url <URL> を付けるか、oshiete host deploy で、デプロイしてください');
  else {
    const url = normalizeBaseUrl(rawUrl);
    if (url.ok) baseUrl = url.value;
    else errors.push(...url.errors);
  }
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
  return ok({ root, client: new HttpHostClient({ baseUrl, user, password, fetch: ctx.host.fetch }) });
}

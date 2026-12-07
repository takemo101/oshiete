// 管理者の認証の方式（`basic`｜`access`）と、Cloudflare Access の設定値（チーム名・AUD）の検査。境界で 1 回、型にする。
import { z } from 'zod';
import { fail, ok, type Result } from '../../../shared';

export const AUTH_MODES = ['basic', 'access'] as const;
export const AuthModeSchema = z.enum(AUTH_MODES);
export type AuthMode = z.infer<typeof AuthModeSchema>;

/** Access のサービストークン（CLI の入り口）。保存しない・出力しない */
export const ACCESS_CLIENT_ID_ENV = 'OSHIETE_HOST_ACCESS_CLIENT_ID';
export const ACCESS_CLIENT_SECRET_ENV = 'OSHIETE_HOST_ACCESS_CLIENT_SECRET';

export function parseAuthMode(text: string): Result<AuthMode, string> {
  const parsed = AuthModeSchema.safeParse(text.trim());
  return parsed.success ? ok(parsed.data) : fail(`--auth は、basic か access です: ${JSON.stringify(text)}`);
}

const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Zero Trust のチーム名（`myteam`。`myteam.cloudflareaccess.com` のドメインではない）。小文字にそろえる */
export function parseAccessTeam(text: string): Result<string, string> {
  const team = text.trim().toLowerCase();
  if (team.includes('.'))
    return fail(
      '--access-team は、チーム名だけを指定してください（例: myteam。myteam.cloudflareaccess.com のようなドメインではありません）',
    );
  if (!DNS_LABEL.test(team))
    return fail(
      '--access-team が使えません（英数字とハイフンだけ。先頭と末尾はハイフンにしない。63 文字まで。例: myteam）',
    );
  return ok(team);
}

const AUD = /^[0-9a-fA-F]{32,64}$/;

/** Access のアプリケーションの AUD タグ（16 進の 32〜64 文字） */
export function parseAccessAud(text: string): Result<string, string> {
  const aud = text.trim();
  return AUD.test(aud)
    ? ok(aud)
    : fail(
        '--access-aud は、Access のアプリケーションの「Application Audience (AUD) Tag」です（16 進の 32〜64 文字）。アプリケーションの Overview で、確かめられます',
      );
}

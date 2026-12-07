// 管理者の認証の方式の設定（変数 `OSHIETE_AUTH`・`OSHIETE_ACCESS_TEAM`・`OSHIETE_ACCESS_AUD`・シークレット `OSHIETE_ADMINS`）を、境界で一度だけ読む。
// 欠けている・読めない設定は、`misconfigured`（管理者の経路は、すべて 503。理由は 1 行。秘密は含めない）。
import { type AccessAdmins, parseAccessAdmins } from './access-admins';
import type { AccessConfig } from './access-jwt';

export type AdminAuthSetting =
  | { readonly mode: 'basic' }
  | ({ readonly mode: 'access' } & AccessConfig & { readonly admins: AccessAdmins })
  | { readonly mode: 'misconfigured'; readonly reason: string };

export interface AdminAuthVars {
  readonly auth?: string | undefined;
  readonly team?: string | undefined;
  readonly aud?: string | undefined;
  /** `OSHIETE_ADMINS` の中身 */
  readonly admins?: string | undefined;
}

/** チーム名：URL の一部になるので、英数字とハイフンだけ（先頭は英数字・63 字まで） */
export const ACCESS_TEAM_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/;

const misconfigured = (reason: string): AdminAuthSetting => ({ mode: 'misconfigured', reason });

export function adminAuthSetting(vars: AdminAuthVars): AdminAuthSetting {
  const auth = (vars.auth ?? '').trim();
  if (auth === '' || auth === 'basic') return { mode: 'basic' };
  if (auth !== 'access') return misconfigured('OSHIETE_AUTH は、basic か access にしてください');
  const team = (vars.team ?? '').trim();
  if (team === '') return misconfigured('OSHIETE_ACCESS_TEAM が設定されていません');
  if (!ACCESS_TEAM_PATTERN.test(team))
    return misconfigured('OSHIETE_ACCESS_TEAM は、英数字とハイフンだけのチーム名にしてください');
  const aud = (vars.aud ?? '').trim();
  if (aud === '') return misconfigured('OSHIETE_ACCESS_AUD が設定されていません');
  const admins = parseAccessAdmins(vars.admins ?? '');
  if (admins.size === 0)
    return misconfigured('OSHIETE_ADMINS に、メールアドレスか token:<クライアント ID> が、1 つもありません');
  return { mode: 'access', team: team.toLowerCase(), aud, admins };
}

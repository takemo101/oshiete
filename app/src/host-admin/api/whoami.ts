// ログイン中の管理者の応答の型と parse。
import { asString, isRecord, oneOf } from './parse';

export const AUTH_MODES = ['basic', 'access'] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

export interface Whoami {
  readonly auth: AuthMode;
  /** ユーザー名・メールアドレス・`token:<クライアント ID>` */
  readonly user: string;
}

export function parseWhoami(v: unknown): Whoami | undefined {
  if (!isRecord(v)) return undefined;
  const auth = oneOf(AUTH_MODES, v.auth);
  const user = asString(v.user);
  return auth === undefined || user === undefined ? undefined : { auth, user };
}

// `OSHIETE_ADMINS` の形の検査。中身（パスワード）を、文面に出さない。
// basic：1 行 1 人、`ユーザー名:パスワード` または `ユーザー名:sha256=<16 進>`。
// access：1 行 1 つ、メールアドレス（人）または `token:<クライアント ID>`（サービストークン）。
import { fail, ok, type Result } from '../../../shared';
import type { AuthMode } from './auth';

export interface Admins {
  readonly text: string;
  /** 最初のユーザー名（`host.json` の既定のユーザーにする。access は、空） */
  readonly firstUser: string;
  /** 伏せたい文字（行の全体と、パスワード部分） */
  readonly secrets: readonly string[];
}

const SHA256 = /^sha256=[0-9a-fA-F]{64}$/;

function parseBasicAdmins(text: string): Result<Admins, string> {
  const secrets: string[] = [];
  let firstUser = '';
  let count = 0;
  const errors: string[] = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (line.trim() === '') continue;
    const colon = line.indexOf(':');
    const user = colon > 0 ? line.slice(0, colon) : '';
    const secret = colon > 0 ? line.slice(colon + 1) : '';
    if (!user || !secret || /\s/.test(user)) {
      errors.push(`${i + 1} 行目が、ユーザー名:パスワード の形ではありません`);
      continue;
    }
    if (secret.startsWith('sha256=') && !SHA256.test(secret))
      errors.push(`${i + 1} 行目の sha256= が、64 桁の 16 進ではありません`);
    count++;
    firstUser ||= user;
    secrets.push(line, secret);
  }
  if (errors.length > 0) return fail(...errors);
  if (count === 0) return fail('管理者が、1 人もいません（1 行に 1 人、ユーザー名:パスワード の形で書きます）');
  return ok({ text: text.replace(/\s+$/, ''), firstUser, secrets });
}

const EMAIL = /^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/;
const TOKEN_ID = /^[A-Za-z0-9._-]+$/;
const TOKEN_PREFIX = /^token:/i;

function parseAccessAdmins(text: string): Result<Admins, string> {
  const lines: string[] = [];
  const errors: string[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line === '') continue;
    if (TOKEN_PREFIX.test(line)) {
      if (TOKEN_ID.test(line.replace(TOKEN_PREFIX, ''))) lines.push(line);
      else errors.push(`${i + 1} 行目の token: の後ろが、クライアント ID（英数字・. ・_・-）ではありません`);
    } else if (line.includes(':'))
      errors.push(
        `${i + 1} 行目は、Basic 認証の形（ユーザー名:パスワード）です。--auth access では、メールアドレスか token:<クライアント ID> を書きます`,
      );
    else if (EMAIL.test(line)) lines.push(line);
    else errors.push(`${i + 1} 行目が、メールアドレスでも token:<クライアント ID> でもありません`);
  }
  if (errors.length > 0) return fail(...errors);
  if (lines.length === 0)
    return fail('管理者が、1 人もいません（1 行に 1 つ、メールアドレスか token:<クライアント ID> を書きます）');
  return ok({ text: lines.join('\n'), firstUser: '', secrets: [] });
}

export const parseAdmins = (text: string, auth: AuthMode): Result<Admins, string> =>
  auth === 'access' ? parseAccessAdmins(text) : parseBasicAdmins(text);

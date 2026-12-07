// 招待者の ID と、URL の秘密（token）。token は、32 バイトの乱数の base64url（43 文字）。保存するのは、SHA-256 のハッシュだけ。
// 照合は、ハッシュで引く（索引）。token・ハッシュは、ログ・エラーに出さない。
import { invariant } from '../result';
import { sha256Hex, toBase64Url, toHex } from './encoding';
import { type InviteId, parseInviteId } from './ids';
import type { RandomSource } from './ports';

export const TOKEN_BYTES = 32;
/** 32 バイトの base64url（`=` なし）の長さ */
const TOKEN_LENGTH = 43;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function newInviteId(random: RandomSource): InviteId {
  const id = parseInviteId(`inv_${toHex(random.bytes(16))}`);
  invariant(id.ok, '乱数から作った招待者の ID が、形に合いません');
  return id.value;
}

export function newInviteToken(random: RandomSource): string {
  const token = toBase64Url(random.bytes(TOKEN_BYTES));
  invariant(token.length === TOKEN_LENGTH, '乱数から作った token の長さが、43 文字ではありません');
  return token;
}

/** URL から来た token の形（形が違えば、引かずに、無効として扱う） */
export const isInviteTokenFormat = (token: string): boolean => TOKEN_FORMAT.test(token);

export const hashInviteToken = (token: string): Promise<string> => sha256Hex(`oshiete-invite\u0000${token}`);

/** 招待の URL（token は、パスに置く。クエリには置かない） */
export const inviteUrl = (origin: string, surveyId: string, token: string): string =>
  `${origin}/s/${surveyId}/i/${token}`;

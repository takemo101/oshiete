// アンケートのパスワード：PBKDF2-SHA256・100,000 回・16 バイトの塩（`crypto.subtle` だけ。Workers は 100,000 回までしか受けない）。
// 保存の形：`pbkdf2$100000$<塩 hex>$<ハッシュ hex>`。パスワードそのものは、保存しない・ログに出さない。
import { equalBytes, fromHex, toHex, utf8 } from './encoding';
import type { RandomSource } from './ports';

export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
/** パスワードの長さ（文字数）の上限 */
export const PASSWORD_MAX = 200;

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, HASH_BITS);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, random: RandomSource): Promise<string> {
  const salt = random.bytes(SALT_BYTES);
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(hash)}`;
}

/** 合っているか。保存の形が読めなければ、合わない（false） */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterations, saltHex, hashHex, ...rest] = stored.split('$');
  const count = Number(iterations);
  if (scheme !== 'pbkdf2' || rest.length > 0 || !Number.isInteger(count) || count < 1 || count > PBKDF2_ITERATIONS) {
    return false;
  }
  const salt = fromHex(saltHex ?? '');
  const expected = fromHex(hashHex ?? '');
  if (salt === undefined || expected === undefined || salt.length === 0) return false;
  return equalBytes(await derive(password, salt, count), expected);
}

/** 読み間違えにくい文字（RFC 4648 の base32 小文字：32 種類なので、偏りがない）で、4 字ずつ区切った 16 字 */
const PASSWORD_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

export function generatePassword(random: RandomSource): string {
  const bytes = random.bytes(16);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    if (i > 0 && i % 4 === 0) out += '-';
    out += PASSWORD_ALPHABET[(bytes[i] ?? 0) & 31];
  }
  return out;
}

/**
 * 誰も知らない（元のパスワードが、存在しない）ハッシュ。招待のアンケートの `passwordHash` に入れる：
 * 古い Worker（招待を知らない）に戻っても、「パスワードなし＝誰でも開ける」にならず、どのパスワードも通らない。
 */
export function unknownPasswordHash(random: RandomSource): string {
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(random.bytes(SALT_BYTES))}$${toHex(random.bytes(HASH_BITS / 8))}`;
}

// 管理者の Basic 認証。シークレット `OSHIETE_ADMINS`：1 行 1 人。`ユーザー名:パスワード`、または `ユーザー名:sha256=<パスワードの SHA-256 の 16 進>`。
// 読めない行（`:` がない・ユーザー名かパスワードが空・`#` で始まる）は、使わない（その人は、入れない）。照合は、定数時間。
import { equalBytes, fromBase64Url, fromHex, sha256, utf8 } from './encoding';

export interface Admin {
  readonly user: string;
  /** パスワードの SHA-256 */
  readonly digest: Uint8Array<ArrayBuffer>;
}

const SHA256_FORM = /^sha256=([0-9a-fA-F]{64})$/;

export async function parseAdmins(text: string): Promise<readonly Admin[]> {
  const admins: Admin[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf(':');
    if (at <= 0) continue;
    const user = trimmed.slice(0, at);
    const secret = trimmed.slice(at + 1);
    if (secret === '') continue;
    const hex = SHA256_FORM.exec(secret)?.[1];
    const digest = hex === undefined ? await sha256(utf8(secret)) : fromHex(hex);
    if (digest !== undefined) admins.push({ user, digest });
  }
  return admins;
}

/** `Authorization: Basic …` を、ユーザー名とパスワードにする */
function credentialsOf(header: string | undefined): { user: string; password: string } | undefined {
  const m = /^Basic +([A-Za-z0-9+/_=-]+)$/i.exec(header ?? '');
  if (m?.[1] === undefined) return undefined;
  // Basic は、標準の base64（`+` `/`）。base64url の読み取りに合わせて、直す
  const bytes = fromBase64Url(m[1].replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  if (bytes === undefined) return undefined;
  const decoded = new TextDecoder().decode(bytes);
  const at = decoded.indexOf(':');
  return at < 0 ? undefined : { user: decoded.slice(0, at), password: decoded.slice(at + 1) };
}

/** 合う管理者がいれば、そのユーザー名。全員と、同じ手間で比べる（途中で止めない） */
export async function authenticateAdmin(
  admins: readonly Admin[],
  header: string | undefined,
): Promise<string | undefined> {
  const given = credentialsOf(header);
  if (given === undefined) return undefined;
  const [userDigest, passwordDigest] = await Promise.all([sha256(utf8(given.user)), sha256(utf8(given.password))]);
  let found: string | undefined;
  for (const admin of admins) {
    const sameUser = equalBytes(await sha256(utf8(admin.user)), userDigest);
    const samePassword = equalBytes(admin.digest, passwordDigest);
    if (sameUser && samePassword) found ??= admin.user;
  }
  return found;
}

// Access の管理者名簿。シークレット `OSHIETE_ADMINS`：1 行 1 つ。メールアドレス（人）、または `token:<クライアント ID>`（サービストークン）。
// 大文字小文字は、区別しない。読めない行（`#` で始まる・空白を含む・`@` がない・`token:` の後が空）は、使わない（その人は、入れない）。
import type { AccessIdentity } from './access-jwt';

export type AccessAdmins = ReadonlySet<string>;

const TOKEN_PREFIX = 'token:';

/** 照合のキー（小文字）。人の `email` が `token:` で始まるものは、サービストークンと取り違えないよう、どの行とも合わせない */
function keyOf(identity: AccessIdentity): string | undefined {
  if (identity.kind === 'token') return `${TOKEN_PREFIX}${identity.clientId.toLowerCase()}`;
  const email = identity.email.toLowerCase();
  return email.startsWith(TOKEN_PREFIX) ? undefined : email;
}

/** 名簿に載せてよい行（小文字にした形）。載せられなければ undefined */
function entryOf(line: string): string | undefined {
  const entry = line.trim().toLowerCase();
  if (entry === '' || entry.startsWith('#') || /\s/.test(entry)) return undefined;
  if (entry.startsWith(TOKEN_PREFIX)) return entry.length > TOKEN_PREFIX.length ? entry : undefined;
  return /^[^@]+@[^@]+$/.test(entry) ? entry : undefined;
}

export function parseAccessAdmins(text: string): AccessAdmins {
  const entries = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const entry = entryOf(line);
    if (entry !== undefined) entries.add(entry);
  }
  return entries;
}

export function isAccessAdmin(admins: AccessAdmins, identity: AccessIdentity): boolean {
  const key = keyOf(identity);
  return key !== undefined && admins.has(key);
}

/** `whoami` に出す名前（メールアドレス・`token:<クライアント ID>`） */
export const accessUserName = (identity: AccessIdentity): string =>
  identity.kind === 'person' ? identity.email : `${TOKEN_PREFIX}${identity.clientId}`;

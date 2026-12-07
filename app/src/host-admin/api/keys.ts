// API キー（MCP）の応答の型と parse。
import { asString, isRecord, nullableString, oneOf, parseList } from './parse';

export const KEY_SCOPES = ['full', 'read'] as const;
export type KeyScope = (typeof KEY_SCOPES)[number];

/** API キー 1 つ（秘密は、含まない。識別用の `prefix` だけ） */
export interface ApiKey {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly scope: KeyScope;
  readonly createdAt: string;
  /** `null`＝無期限 */
  readonly expiresAt: string | null;
  readonly lastUsedAt: string | null;
  readonly status: 'active' | 'expired';
}

function parseApiKey(v: unknown): ApiKey | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const name = asString(v.name);
  const prefix = asString(v.prefix);
  const scope = oneOf(KEY_SCOPES, v.scope);
  const createdAt = asString(v.createdAt);
  const expiresAt = nullableString(v.expiresAt);
  const lastUsedAt = nullableString(v.lastUsedAt);
  // 作成の応答には、状態がない（作った直後は、有効）
  const status = v.status === undefined ? 'active' : oneOf(['active', 'expired'] as const, v.status);
  return id === undefined ||
    name === undefined ||
    prefix === undefined ||
    scope === undefined ||
    createdAt === undefined ||
    expiresAt === undefined ||
    lastUsedAt === undefined ||
    status === undefined
    ? undefined
    : { id, name, prefix, scope, createdAt, expiresAt, lastUsedAt, status };
}

export function parseApiKeys(v: unknown): readonly ApiKey[] | undefined {
  return isRecord(v) ? parseList(v.keys, parseApiKey) : undefined;
}

/** 作成の応答：`secret` は、この応答にだけ出る（1 回だけ見せて、捨てる） */
export interface CreatedKey {
  readonly key: ApiKey;
  readonly secret: string;
}

export function parseCreatedKey(v: unknown): CreatedKey | undefined {
  if (!isRecord(v)) return undefined;
  const key = parseApiKey(v.key);
  const secret = asString(v.secret);
  return key === undefined || secret === undefined || secret === '' ? undefined : { key, secret };
}

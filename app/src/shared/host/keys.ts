// API キー：`/mcp` に入る鍵。形式 `osk_` ＋ 32 バイトの乱数の base64url（43 文字）。保存するのは、SHA-256 のハッシュだけ（平文は、作った応答だけ）。
// 権限（scope）は `full`（全部）・`read`（読み取りだけ）。期限つき（無期限もある）。削除すると、すぐ使えなくなる。
// 秘密・ハッシュは、ログ・エラーに出さない。
import { isObject, isString } from '../json';
import { fail, invariant, ok, type Result } from '../result';
import { sha256Hex, toBase64Url, toHex } from './encoding';
import type { HostError } from './errors';
import { type ApiKeyId, KEY_SCOPES, type KeyScope, parseApiKeyId } from './ids';
import { parseLabel } from './label';
import type { HostCore } from './ports';
import { ADMIN_LIMIT, isThrottled, throttleKey } from './throttle';
import type { StoredApiKey } from './types';

/** 1 つのホストに、持てるキーの数 */
export const API_KEYS_MAX = 50;
/** `/mcp` の回数の制限：キーごとに、1 分に 120 回 */
export const MCP_RATE_LIMIT = 120;
export const MCP_RATE_WINDOW_MS = 60_000;
/** `lastUsedAt` の更新は、この間隔より近ければ、間引く */
const TOUCH_INTERVAL_MS = 60_000;

const SECRET_FORMAT = /^osk_[A-Za-z0-9_-]{43}$/;
const BEARER = /^Bearer +(\S+)$/i;

/** 秘密の形（形が違えば、引かずに、無効として扱う） */
export const isApiKeySecret = (s: string): boolean => SECRET_FORMAT.test(s);

export const hashApiKey = (secret: string): Promise<string> => sha256Hex(`oshiete-key\u0000${secret}`);

export type KeyStatus = 'active' | 'expired';

export const keyStatus = (key: Pick<StoredApiKey, 'expiresAt'>, now: string): KeyStatus =>
  key.expiresAt !== null && Date.parse(key.expiresAt) <= Date.parse(now) ? 'expired' : 'active';

/** 一覧の 1 行。秘密・ハッシュは、含まない */
export interface AdminKey {
  readonly id: ApiKeyId;
  readonly name: string;
  readonly prefix: string;
  readonly scope: KeyScope;
  readonly createdAt: string;
  readonly expiresAt: string | null;
  readonly lastUsedAt: string | null;
  readonly status: KeyStatus;
}

const adminKeyOf = (k: StoredApiKey, now: string): AdminKey => ({
  id: k.id,
  name: k.name,
  prefix: k.prefix,
  scope: k.scope,
  createdAt: k.createdAt,
  expiresAt: k.expiresAt,
  lastUsedAt: k.lastUsedAt,
  status: keyStatus(k, now),
});

const invalid = (path: string, message: string): Result<never, HostError> =>
  fail({ kind: 'invalid-key', issues: [{ path, message }] });

export async function listKeys(core: HostCore): Promise<readonly AdminKey[]> {
  const now = core.clock.now();
  return (await core.repo.listApiKeys()).map((k) => adminKeyOf(k, now));
}

export interface CreatedKey {
  readonly key: Omit<AdminKey, 'lastUsedAt' | 'status'>;
  /** `osk_…`。この応答だけ */
  readonly secret: string;
}

/** 作る。body `{name, scope?, expiresAt?}`（期限は、未来の時刻のみ。null・省略で、無期限） */
export async function createKey(core: HostCore, rawBody: unknown): Promise<Result<CreatedKey, HostError>> {
  if (!isObject(rawBody)) return invalid('', '本文が、JSON のオブジェクトではありません');
  const name = parseLabel(rawBody.name);
  if (!name.ok) return invalid('name', name.errors.join(''));
  const scope = rawBody.scope === undefined ? 'full' : KEY_SCOPES.find((s) => s === rawBody.scope);
  if (scope === undefined) return invalid('scope', `${KEY_SCOPES.join(' か ')} のどちらかにしてください`);
  const now = core.clock.now();
  let expiresAt: string | null = null;
  if (rawBody.expiresAt !== undefined && rawBody.expiresAt !== null) {
    const raw = rawBody.expiresAt;
    const ms = isString(raw) && /^\d{4}-\d{2}-\d{2}/.test(raw) ? Date.parse(raw) : Number.NaN;
    if (Number.isNaN(ms))
      return invalid('expiresAt', 'ISO 8601 の日時（例: 2027-01-31T00:00:00+09:00）か null にしてください');
    if (ms <= Date.parse(now)) return invalid('expiresAt', '期限は、未来の時刻にしてください');
    expiresAt = new Date(ms).toISOString();
  }
  if ((await core.repo.listApiKeys()).length >= API_KEYS_MAX) return fail({ kind: 'key-limit', max: API_KEYS_MAX });

  const secret = `osk_${toBase64Url(core.random.bytes(32))}`;
  invariant(isApiKeySecret(secret), '乱数から作った API キーが、形に合いません');
  const id = parseApiKeyId(`key_${toHex(core.random.bytes(16))}`);
  invariant(id.ok, '乱数から作った API キーの ID が、形に合いません');
  const stored: StoredApiKey = {
    id: id.value,
    name: name.value,
    keyHash: await hashApiKey(secret),
    prefix: secret.slice(0, 'osk_'.length + 6),
    scope,
    createdAt: now,
    expiresAt,
    lastUsedAt: null,
  };
  invariant(await core.repo.addApiKey(stored), 'API キーのハッシュが、重なりました（乱数の異常）');
  const { keyHash: _hash, lastUsedAt: _used, ...shown } = stored;
  return ok({ key: shown, secret });
}

/** 削除（すぐ使えなくなる） */
export async function deleteKey(core: HostCore, rawId: string): Promise<Result<true, HostError>> {
  const id = parseApiKeyId(rawId);
  if (!id.ok || !(await core.repo.deleteApiKey(id.value))) return fail({ kind: 'key-not-found' });
  return ok(true);
}

/**
 * `Authorization: Bearer osk_…` を確かめる。ない・形が違う・知らない・期限切れ・削除済みは、区別せず `unauthorized`。
 * 失敗は IP ごとに数え（10 分で 20 回を超えたら `throttled`）、成功したキーは、1 分に 120 回まで（超えたら `throttled`）。
 */
export async function authenticateApiKey(
  core: HostCore,
  authorization: string | undefined,
  ip: string,
): Promise<Result<StoredApiKey, HostError>> {
  const nowMs = Date.parse(core.clock.now());
  const failKey = await throttleKey('mcp-auth', '-', ip);
  if (await isThrottled(core.repo.attempts, failKey, nowMs, ADMIN_LIMIT)) return fail({ kind: 'throttled' });
  const secret = authorization === undefined ? undefined : BEARER.exec(authorization)?.[1];
  const key =
    secret !== undefined && isApiKeySecret(secret)
      ? await core.repo.findApiKeyByHash(await hashApiKey(secret))
      : undefined;
  if (key === undefined || keyStatus(key, core.clock.now()) === 'expired') {
    await core.repo.attempts.record(failKey, nowMs);
    return fail({ kind: 'unauthorized' });
  }
  const rateKey = await throttleKey('mcp', key.id, '-');
  if ((await core.repo.attempts.count(rateKey, nowMs - MCP_RATE_WINDOW_MS)) >= MCP_RATE_LIMIT) {
    return fail({ kind: 'throttled' });
  }
  await core.repo.attempts.record(rateKey, nowMs);
  if (key.lastUsedAt === null || nowMs - Date.parse(key.lastUsedAt) >= TOUCH_INTERVAL_MS) {
    await core.repo.touchApiKey(key.id, core.clock.now());
  }
  return ok(key);
}

// Cloudflare Access の JWT のテストの道具：WebCrypto で RSA の鍵を作り、本物の署名の JWT を作る（実際の Cloudflare は使わない）。
import { type AccessJwk, type AccessKeys, accessIssuer } from '../../src/shared';

export const TEAM = 'myteam';
export const AUD = 'aud-tag-0123456789';
export const NOW_SECONDS = Date.parse('2026-12-06T00:00:00.000Z') / 1000;

export interface TestKey {
  readonly kid: string;
  readonly publicJwk: AccessJwk;
  readonly privateKey: CryptoKey;
}

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

export async function newTestKey(kid: string): Promise<TestKey> {
  const pair = await crypto.subtle.generateKey(
    { ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { kid, publicJwk: { ...jwk, kid, alg: 'RS256', use: 'sig' }, privateKey: pair.privateKey };
}

const b64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');
const part = (value: unknown): string => b64url(new TextEncoder().encode(JSON.stringify(value)));

export type Claims = Record<string, unknown>;

/** 中身（人）。`overrides` で、足す・上書きする（`undefined` を入れると、消す） */
export function personClaims(email: string, overrides: Claims = {}, nowSeconds = NOW_SECONDS): Claims {
  return withOverrides(
    {
      iss: accessIssuer(TEAM),
      aud: [AUD],
      exp: nowSeconds + 3600,
      iat: nowSeconds,
      nbf: nowSeconds,
      email,
      type: 'app',
    },
    overrides,
  );
}

/** 中身（サービストークン）：`email` がなく、`common_name` がクライアント ID */
export function tokenClaims(clientId: string, overrides: Claims = {}, nowSeconds = NOW_SECONDS): Claims {
  return withOverrides(
    {
      iss: accessIssuer(TEAM),
      aud: [AUD],
      exp: nowSeconds + 3600,
      iat: nowSeconds,
      common_name: clientId,
      type: 'app',
    },
    overrides,
  );
}

function withOverrides(base: Claims, overrides: Claims): Claims {
  const out: Claims = { ...base, ...overrides };
  for (const [k, v] of Object.entries(overrides)) if (v === undefined) delete out[k];
  return out;
}

/** 署名した JWT（`header` を渡せば、ヘッダーを差し替える） */
export async function signJwt(key: TestKey, claims: Claims, header: Claims = {}): Promise<string> {
  const signed = `${part({ alg: 'RS256', typ: 'JWT', kid: key.kid, ...header })}.${part(claims)}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(RSA.name, key.privateKey, new TextEncoder().encode(signed)),
  );
  return `${signed}.${b64url(signature)}`;
}

/** 署名のない JWT（`alg: none`） */
export const unsignedJwt = (claims: Claims): string => `${part({ alg: 'none', typ: 'JWT' })}.${part(claims)}.`;

/** HS256（秘密＝公開鍵の `n`）で署名した JWT：鍵の取り違え攻撃 */
export async function hs256Jwt(key: TestKey, claims: Claims): Promise<string> {
  const secret = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(key.publicJwk.n)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signed = `${part({ alg: 'HS256', typ: 'JWT', kid: key.kid })}.${part(claims)}`;
  return `${signed}.${b64url(new Uint8Array(await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode(signed))))}`;
}

/** 公開鍵の入手先の偽物：いまの鍵の一覧と、呼ばれた回数（`refresh` の数）を持つ */
export class FakeAccessKeys implements AccessKeys {
  readonly calls: { team: string; refresh: boolean }[] = [];
  constructor(public keys: readonly AccessJwk[]) {}
  async jwks(team: string, opts: { refresh: boolean }): Promise<readonly AccessJwk[]> {
    this.calls.push({ team, refresh: opts.refresh });
    return this.keys;
  }
  get refreshes(): number {
    return this.calls.filter((c) => c.refresh).length;
  }
}

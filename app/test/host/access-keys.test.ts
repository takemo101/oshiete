// 公開鍵（JWKS）の取得：キャッシュ・取り直しの回数の制限・失敗の扱い。時計と fetch は、差し替える。
import { describe, expect, it } from 'vitest';
import {
  ACCESS_KEYS_REFRESH_MS,
  ACCESS_KEYS_TTL_MS,
  accessCertsUrl,
  createAccessKeys,
} from '../../src/host/access-keys';
import { AccessKeysUnavailable } from '../../src/shared';
import { newTestKey, TEAM } from '../support/access-jwt';

const jwksResponse = (...keys: object[]): Response => Response.json({ keys, public_cert: { kid: 'ignored' } });

function setup(respond: (n: number) => Response | Error) {
  let now = 1_000_000;
  const urls: string[] = [];
  const fakeFetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    const r = respond(urls.length);
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
  const keys = createAccessKeys({ nowMs: () => now, fetch: fakeFetch });
  return {
    keys,
    urls,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('createAccessKeys', () => {
  it('チームの証明書の URL から取り、1 時間は取り直さない。RSA の鍵だけを読む', async () => {
    const k = await newTestKey('k1');
    const { keys, urls, advance } = setup(() => jwksResponse(k.publicJwk, { kty: 'EC', kid: 'ec', crv: 'P-256' }));
    const first = await keys.jwks(TEAM, { refresh: false });
    expect(first.map((j) => j.kid)).toEqual(['k1']);
    advance(ACCESS_KEYS_TTL_MS - 1);
    await keys.jwks(TEAM, { refresh: false });
    expect(urls).toEqual([accessCertsUrl(TEAM)]);
    expect(urls[0]).toBe('https://myteam.cloudflareaccess.com/cdn-cgi/access/certs');
    advance(1);
    await keys.jwks(TEAM, { refresh: false });
    expect(urls).toHaveLength(2);
  });

  it('refresh（kid が無かった）は、1 分に 1 回まで。1 分たてば、取り直す（鍵の入れ替えが見える）', async () => {
    const k1 = await newTestKey('k1');
    const k2 = await newTestKey('k2');
    const { keys, urls, advance } = setup((n) =>
      n === 1 ? jwksResponse(k1.publicJwk) : jwksResponse(k1.publicJwk, k2.publicJwk),
    );
    await keys.jwks(TEAM, { refresh: false });
    // 取ったばかり：refresh を何度求めても、取り直さない
    for (let i = 0; i < 5; i++) expect((await keys.jwks(TEAM, { refresh: true })).map((j) => j.kid)).toEqual(['k1']);
    expect(urls).toHaveLength(1);
    advance(ACCESS_KEYS_REFRESH_MS);
    expect((await keys.jwks(TEAM, { refresh: true })).map((j) => j.kid)).toEqual(['k1', 'k2']);
    for (let i = 0; i < 5; i++) await keys.jwks(TEAM, { refresh: true });
    expect(urls).toHaveLength(2);
  });

  it('同時の要求は、1 回の取得にまとめる', async () => {
    const k = await newTestKey('k1');
    const { keys, urls } = setup(() => jwksResponse(k.publicJwk));
    await Promise.all([
      keys.jwks(TEAM, { refresh: false }),
      keys.jwks(TEAM, { refresh: false }),
      keys.jwks(TEAM, { refresh: true }),
    ]);
    expect(urls).toHaveLength(1);
  });

  it('取れない（ネットワーク・HTTP エラー・形が違う）：AccessKeysUnavailable。直後は、叩き直さない', async () => {
    for (const bad of [
      new Error('down'),
      new Response('x', { status: 502 }),
      Response.json({ nope: 1 }),
      new Response('not json'),
    ]) {
      const { keys, urls, advance } = setup(() => (bad instanceof Response ? bad.clone() : bad));
      await expect(keys.jwks(TEAM, { refresh: false })).rejects.toBeInstanceOf(AccessKeysUnavailable);
      await expect(keys.jwks(TEAM, { refresh: true })).rejects.toBeInstanceOf(AccessKeysUnavailable);
      expect(urls).toHaveLength(1);
      advance(ACCESS_KEYS_REFRESH_MS);
      await expect(keys.jwks(TEAM, { refresh: false })).rejects.toBeInstanceOf(AccessKeysUnavailable);
      expect(urls).toHaveLength(2);
    }
  });

  it('取れていた鍵があれば、取り直しに失敗しても、古い鍵を使い続ける（期限切れでも）', async () => {
    const k = await newTestKey('k1');
    const { keys, advance } = setup((n) => (n === 1 ? jwksResponse(k.publicJwk) : new Response('x', { status: 500 })));
    await keys.jwks(TEAM, { refresh: false });
    advance(ACCESS_KEYS_TTL_MS);
    expect((await keys.jwks(TEAM, { refresh: false })).map((j) => j.kid)).toEqual(['k1']);
  });
});

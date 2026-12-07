// Access の JWT の検証（verifyAccessJwt）と、管理者の名簿・設定。本物の RSA 署名の JWT で確かめる。
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessError,
  type AccessIdentity,
  type AccessKeys,
  AccessKeysUnavailable,
  accessIssuer,
  adminAuthSetting,
  isAccessAdmin,
  parseAccessAdmins,
  verifyAccessJwt,
} from '../../../src/shared';
import {
  AUD,
  FakeAccessKeys,
  hs256Jwt,
  NOW_SECONDS,
  newTestKey,
  personClaims,
  signJwt,
  TEAM,
  type TestKey,
  tokenClaims,
  unsignedJwt,
} from '../../support/access-jwt';

const cfg = { team: TEAM, aud: AUD };
const nowMs = NOW_SECONDS * 1000;

let key: TestKey;
let other: TestKey;
beforeAll(async () => {
  key = await newTestKey('k1');
  other = await newTestKey('k1'); // 同じ kid の、別の鍵（攻撃者の鍵）
});

const verify = (token: string, keys: AccessKeys = new FakeAccessKeys([key.publicJwk]), at = nowMs) =>
  verifyAccessJwt(token, cfg, keys, at);
const errorOf = async (token: string, keys?: AccessKeys, at?: number): Promise<AccessError['kind'] | 'ok'> => {
  const r = await verify(token, keys, at);
  return r.ok ? 'ok' : (r.errors[0]?.kind ?? 'ok');
};

describe('verifyAccessJwt：受け入れる', () => {
  it('人（email）', async () => {
    const r = await verify(await signJwt(key, personClaims('Alice@Example.com')));
    expect(r).toEqual({ ok: true, value: { kind: 'person', email: 'Alice@Example.com' } });
  });
  it('サービストークン（common_name）', async () => {
    const r = await verify(await signJwt(key, tokenClaims('abc123.access')));
    expect(r).toEqual({ ok: true, value: { kind: 'token', clientId: 'abc123.access' } });
  });
  it('aud が文字列でも、配列の一つでも通る', async () => {
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { aud: AUD })))).toBe('ok');
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { aud: ['other', AUD] })))).toBe('ok');
  });
  it('期限・開始は、60 秒の猶予がある', async () => {
    const expired = await signJwt(key, personClaims('a@b.c', { exp: NOW_SECONDS - 59 }));
    expect(await errorOf(expired)).toBe('ok');
    const early = await signJwt(key, personClaims('a@b.c', { nbf: NOW_SECONDS + 59 }));
    expect(await errorOf(early)).toBe('ok');
  });
  it('nbf がなくても通る', async () => {
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { nbf: undefined })))).toBe('ok');
  });
});

describe('verifyAccessJwt：断る', () => {
  it('alg: none・HS256（公開鍵を秘密にした署名）・RS256 以外', async () => {
    expect(await errorOf(unsignedJwt(personClaims('a@b.c')))).toBe('unsupported-alg');
    expect(await errorOf(await hs256Jwt(key, personClaims('a@b.c')))).toBe('unsupported-alg');
    expect(await errorOf(await signJwt(key, personClaims('a@b.c'), { alg: 'RS512' }))).toBe('unsupported-alg');
    expect(await errorOf(await signJwt(key, personClaims('a@b.c'), { alg: 'rs256' }))).toBe('unsupported-alg');
  });
  it('署名が違う（別の鍵で署名・中身の書き換え・署名の欠落）', async () => {
    expect(await errorOf(await signJwt(other, personClaims('a@b.c')))).toBe('bad-signature');
    const [h, , s] = (await signJwt(key, personClaims('a@b.c'))).split('.');
    const forged = Buffer.from(JSON.stringify(personClaims('boss@b.c'))).toString('base64url');
    expect(await errorOf(`${h}.${forged}.${s}`)).toBe('bad-signature');
    expect(await errorOf(`${h}.${forged}.`)).toBe('bad-signature');
  });
  it('発行元・宛先が違う', async () => {
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { iss: accessIssuer('evil') })))).toBe(
      'wrong-issuer',
    );
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { iss: `${accessIssuer(TEAM)}/` })))).toBe(
      'wrong-issuer',
    );
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { aud: ['other'] })))).toBe('wrong-audience');
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { aud: undefined })))).toBe('malformed');
  });
  it('期限切れ・まだ有効でない（猶予の外）', async () => {
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { exp: NOW_SECONDS - 61 })))).toBe('expired');
    expect(await errorOf(await signJwt(key, personClaims('a@b.c', { nbf: NOW_SECONDS + 61 })))).toBe('not-yet-valid');
  });
  it('未知の kid（取り直しても無い）・kid がない', async () => {
    const keys = new FakeAccessKeys([key.publicJwk]);
    expect(await errorOf(await signJwt(key, personClaims('a@b.c'), { kid: 'nope' }), keys)).toBe('unknown-key');
    expect(await errorOf(await signJwt(key, personClaims('a@b.c'), { kid: undefined }), keys)).toBe('malformed');
  });
  it('email も common_name もない・空', async () => {
    expect(await errorOf(await signJwt(key, personClaims('', { email: undefined })))).toBe('no-identity');
    expect(await errorOf(await signJwt(key, personClaims('', { email: '' })))).toBe('no-identity');
  });
  it('JWT の形でないもの', async () => {
    for (const bad of ['', 'abc', 'a.b', 'a.b.c.d', '..', '!!!.@@@.###']) expect(await errorOf(bad)).toBe('malformed');
    const notJson = Buffer.from('not json').toString('base64url');
    expect(await errorOf(`${notJson}.${notJson}.${notJson}`)).toBe('malformed');
  });
  it('読めない公開鍵（JWKS の壊れた鍵）では、通らない', async () => {
    const broken = new FakeAccessKeys([{ kty: 'RSA', kid: 'k1', n: 'AA', e: 'AQAB' }]);
    expect(await errorOf(await signJwt(key, personClaims('a@b.c')), broken)).toBe('bad-signature');
  });
});

describe('verifyAccessJwt：鍵の取り直し', () => {
  it('kid が見つからなければ、1 度だけ取り直す。取り直した鍵で通る（鍵の入れ替え）', async () => {
    const rotated = await newTestKey('k2');
    const keys = new FakeAccessKeys([key.publicJwk]);
    const token = await signJwt(rotated, personClaims('a@b.c'));
    // 取り直しで、新しい鍵が見える
    const original = keys.jwks.bind(keys);
    keys.jwks = async (team, opts) => {
      if (opts.refresh) keys.keys = [key.publicJwk, rotated.publicJwk];
      return original(team, opts);
    };
    expect(await errorOf(token, keys)).toBe('ok');
    expect(keys.calls.map((c) => c.refresh)).toEqual([false, true]);
  });
  it('既知の kid なら、取り直さない', async () => {
    const keys = new FakeAccessKeys([key.publicJwk]);
    await verify(await signJwt(key, personClaims('a@b.c')), keys);
    expect(keys.refreshes).toBe(0);
  });
  it('公開鍵を取れないときは、認証の失敗にせず、そのまま投げる（呼び出し側が 503 にする）', async () => {
    const down: AccessKeys = {
      jwks: async () => {
        throw new AccessKeysUnavailable('down');
      },
    };
    await expect(verify(await signJwt(key, personClaims('a@b.c')), down)).rejects.toBeInstanceOf(AccessKeysUnavailable);
  });
});

describe('管理者の名簿', () => {
  const person = (email: string): AccessIdentity => ({ kind: 'person', email });
  const token = (clientId: string): AccessIdentity => ({ kind: 'token', clientId });
  const admins = parseAccessAdmins(
    [
      '# 管理者',
      'Alice@Example.com',
      '  bob@example.com  ',
      'token:CLI-ID.access',
      '',
      'not an email',
      'token:',
      'a@b@c',
      'x y@z',
    ].join('\n'),
  );

  it('メールアドレスと token: だけが載る。大文字小文字は区別しない', () => {
    expect([...admins].sort()).toEqual(['alice@example.com', 'bob@example.com', 'token:cli-id.access']);
    expect(isAccessAdmin(admins, person('ALICE@example.COM'))).toBe(true);
    expect(isAccessAdmin(admins, token('cli-id.ACCESS'))).toBe(true);
  });
  it('載っていない人・人と token の取り違えは、入れない', () => {
    expect(isAccessAdmin(admins, person('mallory@example.com'))).toBe(false);
    expect(isAccessAdmin(admins, person('token:cli-id.access'))).toBe(false);
    expect(isAccessAdmin(admins, token('alice@example.com'))).toBe(false);
  });
});

describe('adminAuthSetting', () => {
  const ok = { auth: 'access', team: 'MyTeam', aud: ' aud-1 ', admins: 'a@b.c' };
  it('未指定・空・basic は basic', () => {
    expect(adminAuthSetting({})).toEqual({ mode: 'basic' });
    expect(adminAuthSetting({ auth: '  ' })).toEqual({ mode: 'basic' });
    expect(adminAuthSetting({ auth: 'basic', team: 'ignored' })).toEqual({ mode: 'basic' });
  });
  it('access：team は小文字・aud は trim', () => {
    expect(adminAuthSetting(ok)).toMatchObject({ mode: 'access', team: 'myteam', aud: 'aud-1' });
  });
  it('欠けた・読めない設定は misconfigured（理由は 1 行で、秘密を含まない）', () => {
    const cases = [
      { ...ok, auth: 'acess' },
      { ...ok, team: undefined },
      { ...ok, team: 'evil.com/x#' },
      { ...ok, team: 'a b' },
      { ...ok, aud: ' ' },
      { ...ok, admins: undefined },
      { ...ok, admins: '# だけ\nuser:password' },
    ];
    for (const c of cases) {
      const s = adminAuthSetting(c);
      expect(s.mode).toBe('misconfigured');
      if (s.mode === 'misconfigured') {
        expect(s.reason).not.toContain('\n');
        expect(s.reason).not.toContain('password');
      }
    }
  });
});

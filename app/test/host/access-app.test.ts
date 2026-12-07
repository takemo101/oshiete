// 管理者の認証 `OSHIETE_AUTH=access`：Cloudflare Access の JWT を、Worker が検証してから信用する。
// 本物の RSA 署名の JWT（WebCrypto）を使う。Basic（既定）の振る舞いが変わらないことも確かめる。
import { beforeAll, describe, expect, it } from 'vitest';
import { adminAuthSetting } from '../../src/shared';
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
} from '../support/access-jwt';
import { demoSurvey } from '../support/demo-survey';
import { ADMIN_AUTH, enter, type Harness, json, makeHarness } from './harness';

const ADMINS = ['alice@example.com', 'token:cli-client.access'].join('\n');
const HEADER = 'cf-access-jwt-assertion';
const COOKIE = 'CF_Authorization';

let key: TestKey;
let rogue: TestKey;
beforeAll(async () => {
  key = await newTestKey('k1');
  rogue = await newTestKey('k1');
});

const setting = (over: Parameters<typeof adminAuthSetting>[0] = {}) =>
  adminAuthSetting({ auth: 'access', team: TEAM, aud: AUD, admins: ADMINS, ...over });

function accessHarness(over: Parameters<typeof adminAuthSetting>[0] = {}, keys = new FakeAccessKeys([key.publicJwk])) {
  const h = makeHarness({ admins: over.admins ?? ADMINS, adminAuth: setting(over), accessKeys: keys });
  // 時計は、JWT の日時に合わせてある（2026-12-06T00:00:00Z）
  expect(h.nowMs() / 1000).toBe(NOW_SECONDS);
  return { h, keys };
}

const alice = (over = {}) => signJwt(key, personClaims('Alice@Example.com', over));
const viaHeader = (jwt: string) => ({ headers: { [HEADER]: jwt } });
const viaCookie = (jwt: string) => ({ cookie: `${COOKIE}=${jwt}` });
const listing = (h: Harness, init: Parameters<Harness['call']>[1]) => h.call('/api/admin/surveys', init);

describe('access：受け入れる', () => {
  it('人：ヘッダーの JWT で、管理者の API・画面に入れる。whoami は、メールアドレスと auth:"access"', async () => {
    const { h } = accessHarness();
    const jwt = await alice();
    expect((await listing(h, viaHeader(jwt))).status).toBe(200);
    for (const path of ['/admin', '/admin.js', '/admin.css']) {
      expect((await h.call(path, viaHeader(jwt))).status).toBe(200);
    }
    const who = await h.call('/api/admin/whoami', viaHeader(jwt));
    expect(who.status).toBe(200);
    expect(await json(who)).toEqual({ auth: 'access', user: 'Alice@Example.com' });
  });

  it('サービストークン（CLI）：common_name を token:<id> として照合する。whoami は token:…', async () => {
    const { h } = accessHarness();
    const jwt = await signJwt(key, tokenClaims('cli-client.access'));
    expect((await listing(h, viaHeader(jwt))).status).toBe(200);
    expect(await json(await h.call('/api/admin/whoami', viaHeader(jwt)))).toEqual({
      auth: 'access',
      user: 'token:cli-client.access',
    });
  });

  it('Cookie CF_Authorization でも入れる（ヘッダーがないとき）', async () => {
    const { h } = accessHarness();
    const jwt = await alice();
    expect((await listing(h, viaCookie(jwt))).status).toBe(200);
    expect((await h.call('/admin', viaCookie(jwt))).status).toBe(200);
  });

  it('ヘッダーがあれば、ヘッダーを使う（壊れたヘッダー＋正しい Cookie は、通さない）', async () => {
    const { h } = accessHarness();
    const res = await listing(h, { headers: { [HEADER]: 'garbage' }, cookie: `${COOKIE}=${await alice()}` });
    expect(res.status).toBe(401);
  });

  it('名簿は、大文字小文字を区別しない', async () => {
    const { h } = accessHarness({ admins: 'ALICE@EXAMPLE.COM' });
    expect((await listing(h, viaHeader(await alice()))).status).toBe(200);
  });

  it('時計が進んで期限が切れると、断る（猶予 60 秒）', async () => {
    const { h } = accessHarness();
    const jwt = await alice({ exp: NOW_SECONDS + 100 });
    expect((await listing(h, viaHeader(jwt))).status).toBe(200);
    h.advance(159_000);
    expect((await listing(h, viaHeader(jwt))).status).toBe(200);
    h.advance(2_000);
    expect((await listing(h, viaHeader(jwt))).status).toBe(401);
  });
});

describe('access：断る', () => {
  it('JWT がない：401（Basic のダイアログを出さない）', async () => {
    const { h } = accessHarness();
    for (const path of ['/api/admin/surveys', '/api/admin/whoami', '/admin', '/admin.js', '/admin.css']) {
      const res = await h.call(path);
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toBeNull();
    }
    // Basic の資格情報は、access では使えない
    expect((await listing(h, { authorization: ADMIN_AUTH })).status).toBe(401);
  });

  it('偽造：検証の前に、ヘッダーを信用しない（署名なし・alg:none・HS256・別の鍵・書き換え・メールだけのヘッダー）', async () => {
    const { h } = accessHarness();
    const claims = personClaims('alice@example.com');
    const [head, , sig] = (await alice()).split('.');
    const tampered = `${head}.${Buffer.from(JSON.stringify(personClaims('alice@example.com', { aud: [AUD, 'x'] }))).toString('base64url')}.${sig}`;
    const forgeries = [
      unsignedJwt(claims),
      await hs256Jwt(key, claims),
      await signJwt(rogue, claims), // 同じ kid の、攻撃者の鍵
      await signJwt(key, claims, { alg: 'none' }),
      tampered,
      'alice@example.com',
      'Bearer x.y.z',
    ];
    for (const jwt of forgeries) {
      for (const send of [viaHeader, viaCookie]) {
        const res = await listing(h, send(jwt));
        expect(res.status).toBe(401);
        expect(res.headers.get('www-authenticate')).toBeNull();
        expect(await res.text()).not.toContain('alice');
      }
    }
    expect((await h.call('/admin', viaHeader(unsignedJwt(claims)))).status).toBe(401);
    // Access の別のヘッダー（メール）は、見ない
    expect((await listing(h, { headers: { 'cf-access-authenticated-user-email': 'alice@example.com' } })).status).toBe(
      401,
    );
  });

  it('発行元・宛先・期限・開始が違う：401', async () => {
    const { h } = accessHarness();
    const bads = [
      await alice({ iss: 'https://evil.cloudflareaccess.com' }),
      await alice({ aud: ['other-app'] }),
      await alice({ exp: NOW_SECONDS - 3600 }),
      await alice({ nbf: NOW_SECONDS + 3600 }),
    ];
    for (const jwt of bads) expect((await listing(h, viaHeader(jwt))).status).toBe(401);
  });

  it('正しい JWT でも、名簿にいない：403（401 と区別する）。トークンも、名簿にあるものだけ', async () => {
    const { h } = accessHarness();
    const mallory = await signJwt(key, personClaims('mallory@example.com'));
    const res = await listing(h, viaHeader(mallory));
    expect(res.status).toBe(403);
    expect(res.headers.get('www-authenticate')).toBeNull();
    expect((await h.call('/admin', viaHeader(mallory))).status).toBe(403);
    expect((await h.call('/api/admin/whoami', viaHeader(mallory))).status).toBe(403);
    const otherToken = await signJwt(key, tokenClaims('other-client.access'));
    expect((await listing(h, viaHeader(otherToken))).status).toBe(403);
    // 人の email が token: で始まっても、トークンとして扱わない
    const spoof = await signJwt(key, personClaims('token:cli-client.access'));
    expect((await listing(h, viaHeader(spoof))).status).toBe(403);
  });

  it('未知の kid：1 度だけ取り直して、それでも無ければ 401。鍵が入れ替わっていれば、通る', async () => {
    const keys = new FakeAccessKeys([key.publicJwk]);
    const { h } = accessHarness({}, keys);
    const next = await newTestKey('k2');
    const jwt = await signJwt(next, personClaims('alice@example.com'));
    expect((await listing(h, viaHeader(jwt))).status).toBe(401);
    expect(keys.refreshes).toBe(1);
    keys.keys = [key.publicJwk, next.publicJwk];
    expect((await listing(h, viaHeader(jwt))).status).toBe(200);
  });

  it('公開鍵を取れない：503（認証の失敗にしない）。理由は 1 行で、JWT を含まない', async () => {
    const { AccessKeysUnavailable } = await import('../../src/shared');
    const h = makeHarness({
      admins: ADMINS,
      adminAuth: setting(),
      accessKeys: {
        jwks: async () => {
          throw new AccessKeysUnavailable('down');
        },
      },
    });
    const jwt = await alice();
    const res = await listing(h, viaHeader(jwt));
    expect(res.status).toBe(503);
    const body = await json(res);
    expect(body.kind).toBe('auth-unavailable');
    expect(JSON.stringify(body)).not.toContain(jwt);
    expect(String(body.error)).not.toContain('\n');
  });
});

describe('access：総当たり対策・CSRF', () => {
  it('Basic の総当たり対策は、access では使わない（失敗が続いても、429 にならず、正しい JWT は通る）', async () => {
    const { h } = accessHarness();
    for (let i = 0; i < 30; i++) expect((await listing(h, { ...viaHeader('bad'), ip: '9.9.9.9' })).status).toBe(401);
    expect((await listing(h, { ...viaHeader(await alice()), ip: '9.9.9.9' })).status).toBe(200);
  });

  it('Cookie で入るので、書き込みは、X-Requested-With と Origin の検査も要る', async () => {
    const { h } = accessHarness();
    const cookie = viaCookie(await alice()).cookie;
    const body = { survey: { ...demoSurvey(), id: 'ops' }, share: 'distribute' };
    const noHeader = await h.call('/api/admin/surveys/ops', { method: 'PUT', json: body, cookie, csrf: false });
    expect(noHeader.status).toBe(403);
    const foreign = await h.call('/api/admin/surveys/ops', {
      method: 'PUT',
      json: body,
      cookie,
      headers: { origin: 'https://evil.example' },
    });
    expect(foreign.status).toBe(403);
    expect((await h.call('/api/admin/surveys/ops', { method: 'PUT', json: body, cookie })).status).toBe(200);
  });
});

describe('access：回答者の経路は、変わらない', () => {
  it('Access なしで、アンケートのパスワードだけで答えられる。管理者の経路は、JWT が要る', async () => {
    const { h } = accessHarness();
    const jwt = await alice();
    const res = await h.call('/api/admin/surveys/ops', {
      ...viaHeader(jwt),
      method: 'PUT',
      json: { survey: { ...demoSurvey(), id: 'ops' }, share: 'distribute' },
    });
    expect(res.status).toBe(200);
    const published = await json(res);
    const password = String(published.password);
    const gate = await h.call('/s/ops');
    expect(gate.status).toBe(200);
    expect(await gate.text()).toContain('type="password"');
    expect((await h.call('/api/s/ops/state')).status).toBe(401);
    const jar = await enter(h, 'ops', password);
    expect((await h.call('/s/ops', { cookie: jar.header() })).status).toBe(200);
  });
});

describe('access：設定の誤り（管理者の経路は、すべて 503。回答者は、動く）', () => {
  const cases: [string, Parameters<typeof adminAuthSetting>[0]][] = [
    ['OSHIETE_ACCESS_TEAM がない', { team: undefined }],
    ['OSHIETE_ACCESS_AUD がない', { aud: '' }],
    ['OSHIETE_ADMINS が空', { admins: '' }],
    ['OSHIETE_AUTH が、basic でも access でもない', { auth: 'acess' }],
    ['チーム名が、URL として怪しい', { team: 'evil.example/x#' }],
  ];
  for (const [name, over] of cases) {
    it(`${name}`, async () => {
      const { h } = accessHarness(over);
      const jwt = await alice();
      for (const path of ['/admin', '/admin.js', '/admin.css', '/api/admin/surveys', '/api/admin/whoami']) {
        const res = await h.call(path, { ...viaHeader(jwt), authorization: ADMIN_AUTH });
        expect(res.status).toBe(503);
        const text = await res.text();
        expect(text.trim().split('\n')).toHaveLength(1);
        expect(text).not.toContain(jwt);
        expect(text).not.toContain('alice@example.com');
      }
      expect((await h.call('/')).status).toBe(200); // 回答者の側は、動く
    });
  }
});

describe('basic（既定）：変わらない', () => {
  it('JWT は無視する。Basic だけが通り、whoami はユーザー名と auth:"basic"', async () => {
    const h = makeHarness({ accessKeys: new FakeAccessKeys([key.publicJwk]) });
    const jwt = await alice();
    expect((await listing(h, viaHeader(jwt))).status).toBe(401);
    expect((await listing(h, viaCookie(jwt))).status).toBe(401);
    const res = await listing(h, { authorization: ADMIN_AUTH });
    expect(res.status).toBe(200);
    expect(await json(await h.admin('/api/admin/whoami'))).toEqual({ auth: 'basic', user: 'admin' });
  });

  it('401 は WWW-Authenticate つき。総当たり対策（IP ごとに 20 回）は、いまも効く', async () => {
    const h = makeHarness();
    const first = await h.call('/api/admin/surveys');
    expect(first.status).toBe(401);
    expect(first.headers.get('www-authenticate')).toContain('Basic');
    for (let i = 0; i < 25; i++) await h.call('/api/admin/surveys', { ip: '8.8.8.8' });
    expect((await h.call('/api/admin/surveys', { ip: '8.8.8.8', authorization: ADMIN_AUTH })).status).toBe(429);
  });

  it('OSHIETE_AUTH=basic を明示しても、同じ', async () => {
    const h = makeHarness({ adminAuth: adminAuthSetting({ auth: 'basic' }) });
    expect((await h.admin('/api/admin/surveys')).status).toBe(200);
    expect((await h.call('/api/admin/surveys')).status).toBe(401);
  });
});

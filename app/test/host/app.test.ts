// ホスト型のアプリ（Hono）を、`app.request()` とメモリの保存先で試す。認証・クッキー・CSRF・秘密の遮断・公開の状態・往復。
import { describe, expect, it } from 'vitest';
import { demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { jsonScript } from '../support/public-dir';
import {
  ADMIN_AUTH,
  ADMIN_PASSWORD,
  ADMIN_USER,
  basic,
  enter,
  Jar,
  json,
  makeHarness,
  ORIGIN,
  publish,
} from './harness';

const survey = () => ({ ...demoSurvey(), id: 'ops' });
const cookieName = 'oshiete_s_ops';
const SECRETS = ['SECRET-PURPOSE', 'SECRET-INTENT-TOOL', 'SECRET-INTENT-PAIN', 'SECRET-INTENT-LOAD'];

describe('管理者の Basic 認証', () => {
  it('認証なし・違うパスワードは 401（WWW-Authenticate つき・理由は出さない）。合えば入れる', async () => {
    const h = makeHarness();
    for (const path of ['/admin', '/admin.js', '/admin.css', '/api/admin/surveys']) {
      const none = await h.call(path);
      expect(none.status, path).toBe(401);
      expect(none.headers.get('www-authenticate')).toBe('Basic realm="oshiete", charset="UTF-8"');
      const wrong = await h.call(path, { authorization: basic(ADMIN_USER, 'nope') });
      expect(wrong.status, path).toBe(401);
      expect(await wrong.text()).not.toContain('パスワード');
      const wrongUser = await h.call(path, { authorization: basic('root', ADMIN_PASSWORD) });
      expect(wrongUser.status, path).toBe(401);
    }
    const page = await h.admin('/admin');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect((await h.admin('/admin.js')).status).toBe(200);
    expect((await h.admin('/admin.css')).headers.get('content-type')).toContain('text/css');
    expect((await h.admin('/api/admin/surveys')).status).toBe(200);
  });

  it('ユーザー名:sha256=<16 進> の行でも入れる。複数人・コメント行', async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hashed-pass'));
    const hex = Buffer.from(digest).toString('hex');
    const h = makeHarness({ admins: `# 管理者\nalice:plain\nbob:sha256=${hex}\n` });
    expect((await h.call('/admin', { authorization: basic('bob', 'hashed-pass') })).status).toBe(200);
    expect((await h.call('/admin', { authorization: basic('bob', hex) })).status).toBe(401);
    expect((await h.call('/admin', { authorization: basic('alice', 'plain') })).status).toBe(200);
  });

  it('OSHIETE_ADMINS が空なら、誰も入れない', async () => {
    const h = makeHarness({ admins: '' });
    expect((await h.call('/admin', { authorization: basic('', '') })).status).toBe(401);
  });

  it('失敗が続くと 429（同じ接続元だけ）', async () => {
    const h = makeHarness();
    for (let i = 0; i < 20; i++) expect((await h.call('/admin', { authorization: basic('x', 'y') })).status).toBe(401);
    expect((await h.call('/admin', { authorization: ADMIN_AUTH })).status).toBe(429);
    expect((await h.call('/admin', { authorization: ADMIN_AUTH, ip: 'elsewhere' })).status).toBe(200);
  });

  it('回答者のクッキーでは、管理者の経路に入れない', async () => {
    const h = makeHarness();
    const pub = await publish(h, survey(), { share: 'distribute', password: 'pw-1' });
    expect(pub.ok).toBe(true);
    const jar = await enter(h, 'ops', 'pw-1');
    for (const path of [
      '/admin',
      '/api/admin/surveys',
      '/api/admin/surveys/ops/responses',
      '/api/admin/surveys/ops/table.csv',
    ]) {
      expect((await h.call(path, { cookie: jar.header() })).status, path).toBe(401);
    }
    const del = await h.call('/api/admin/surveys/ops?confirm=ops', { method: 'DELETE', cookie: jar.header() });
    expect(del.status).toBe(401);
    expect(await h.repo.getSurvey(survey().id as never)).toBeDefined();
  });
});

describe('回答者のパスワードとクッキー', () => {
  it('間違いは 401、5 回を超えると 429（合っていても。窓が過ぎれば戻る）', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'right-one' });
    for (let i = 0; i < 5; i++) {
      const r = await h.call('/s/ops/unlock', { json: { password: `bad-${i}` } });
      expect(r.status).toBe(401);
      expect(r.headers.get('set-cookie')).toBeNull();
    }
    expect((await h.call('/s/ops/unlock', { json: { password: 'bad-5' } })).status).toBe(429);
    expect((await h.call('/s/ops/unlock', { json: { password: 'right-one' } })).status).toBe(429);
    // 別の接続元は、数えが別
    expect((await h.call('/s/ops/unlock', { json: { password: 'right-one' }, ip: 'other' })).status).toBe(200);
    h.advance(10 * 60 * 1000 + 1);
    expect((await h.call('/s/ops/unlock', { json: { password: 'right-one' } })).status).toBe(200);
  });

  it('クッキーは HttpOnly・Secure・SameSite=Lax・Path=/・30 日', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const res = await h.call('/s/ops/unlock', { json: { password: 'pw' } });
    const line = res.headers.get('set-cookie') ?? '';
    expect(line).toContain(`${cookieName}=`);
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/Secure/i);
    expect(line).toMatch(/SameSite=Lax/i);
    expect(line).toContain('Path=/');
    expect(line).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
  });

  it('改ざん・別のアンケートのクッキー・パスワード変更前のクッキーは、API で 401', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    await publish(h, { ...demoSurvey(), id: 'other' }, { share: 'distribute', password: 'pw' });
    const jar = await enter(h, 'ops', 'pw');
    const good = jar.get(cookieName) ?? '';
    const state = (cookie: string, id = 'ops') => h.call(`/api/s/${id}/state`, { cookie });
    expect((await state(`${cookieName}=${good}`)).status).toBe(200);

    // 本文を書き換える（署名は、そのまま）
    const [payload = '', mac = ''] = good.split('.');
    const forged = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    forged.pid = 'f'.repeat(32);
    const tampered = `${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${mac}`;
    expect((await state(`${cookieName}=${tampered}`)).status).toBe(401);
    expect((await state(`${cookieName}=${payload}.${mac.slice(0, -2)}AA`)).status).toBe(401);
    expect((await state(`${cookieName}=garbage`)).status).toBe(401);

    // 別のアンケートのクッキーを、名前だけ付け替えても通らない
    const otherJar = await enter(h, 'other', 'pw');
    expect((await state(`${cookieName}=${otherJar.get('oshiete_s_other')}`)).status).toBe(401);
    expect((await state(`oshiete_s_other=${good}`, 'other')).status).toBe(401);

    // パスワードを変えると、古いクッキーは使えない（入力画面に戻る）
    const changed = await h.admin('/api/admin/surveys/ops/password', { json: { password: 'new-pw' } });
    expect(changed.status).toBe(200);
    expect((await state(`${cookieName}=${good}`)).status).toBe(401);
    const page = await h.call('/s/ops', { cookie: `${cookieName}=${good}` });
    expect(await page.text()).toContain('type="password"');
  });

  it('30 日を過ぎたクッキーは使えない', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const jar = await enter(h, 'ops', 'pw');
    h.advance(30 * 24 * 60 * 60 * 1000 + 1000);
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(401);
  });

  it('パスワードを変えても、入り直せば、同じ回答者として自分の回答に戻れる', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const jar = await enter(h, 'ops', 'pw');
    await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    await h.admin('/api/admin/surveys/ops/password', { json: { password: 'pw2' } });
    const again = await enter(h, 'ops', 'pw2', jar);
    const state = await json(await h.call('/api/s/ops/state', { cookie: again.header() }));
    expect(state.state).not.toBeNull();
  });

  it('パスワードなしのアンケートは、URL を開くだけで入れて、匿名の ID が付く', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', noPassword: true });
    const page = await h.call('/s/ops');
    expect(page.status).toBe(200);
    const jar = new Jar().take(page);
    expect(jar.get(cookieName)).toBeTruthy();
    const put = await h.call('/api/s/ops/state', {
      method: 'PUT',
      cookie: jar.header(),
      json: stateBody(someAnswers()),
    });
    expect(put.status).toBe(200);
  });

  it('入力画面（フォーム）：スクリプトなしで入れる（外観の /theme.js だけ）。違えば 401 の画面。題は HTML エスケープする', async () => {
    const h = makeHarness();
    const title = '<img src=x onerror=alert(1)>&"\'';
    await publish(h, { ...survey(), title }, { share: 'distribute', password: 'pw' });
    const gate = await h.call('/s/ops');
    expect(gate.status).toBe(200);
    const html = await gate.text();
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&amp;&quot;&#39;');
    expect(html).toContain('action="/s/ops/unlock"');
    expect(gate.headers.get('content-security-policy')).toContain("default-src 'none'");
    // スクリプトは、同じオリジンの外観の反映（/theme.js）だけ。インラインは、CSP でも禁止
    expect(html.match(/<script[^>]*>/g)).toEqual(['<script src="/theme.js">']);
    expect(gate.headers.get('content-security-policy')).toContain("script-src 'self';");
    expect(html).not.toContain('SECRET');

    const bad = await h.call('/s/ops/unlock', { form: { password: 'no' } });
    expect(bad.status).toBe(401);
    expect(await bad.text()).toContain('パスワードが違います');
    const good = await h.call('/s/ops/unlock', { form: { password: 'pw' } });
    expect(good.status).toBe(303);
    expect(good.headers.get('location')).toBe('/s/ops');
    const jar = new Jar().take(good);
    const page = await h.call('/s/ops', { cookie: jar.header() });
    expect(await page.text()).toContain('FAKE-ENGINE');
  });
});

describe('/theme.js（外観の反映）', () => {
  it('認証なしで取れる。保存された外観を、<html data-theme> に反映するだけの、短い JS', async () => {
    const h = makeHarness();
    const res = await h.call('/theme.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const js = await res.text();
    expect(js).toContain('oshiete-theme');
    expect(js).toContain('data-theme');
    expect(js.length).toBeLessThan(400);
  });
});

describe('CSRF', () => {
  it('/api/ の書き込みは X-Requested-With: oshiete が必要（403）', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const jar = await enter(h, 'ops', 'pw');
    const missing = await h.call('/api/s/ops/state', {
      method: 'PUT',
      cookie: jar.header(),
      json: stateBody({}),
      csrf: false,
    });
    expect(missing.status).toBe(403);
    const wrong = await h.call('/api/s/ops/state', {
      method: 'PUT',
      cookie: jar.header(),
      json: stateBody({}),
      csrf: false,
      headers: { 'x-requested-with': 'fetch' },
    });
    expect(wrong.status).toBe(403);
    const submit = await h.call('/api/s/ops/submit', { cookie: jar.header(), json: stateBody({}), csrf: false });
    expect(submit.status).toBe(403);
    const adminWrite = await h.admin('/api/admin/surveys/ops/close', { json: {}, csrf: false });
    expect(adminWrite.status).toBe(403);
    expect(
      (await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody({}) })).status,
    ).toBe(200);
  });

  it('Origin が自分のオリジンでなければ 403（GET は、見ない）。同じオリジンは通る', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const jar = await enter(h, 'ops', 'pw');
    const put = (origin: string) =>
      h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody({}), headers: { origin } });
    expect((await put('https://evil.example')).status).toBe(403);
    expect((await put('null')).status).toBe(403);
    expect((await put(ORIGIN.replace('https', 'http'))).status).toBe(403);
    expect((await put(ORIGIN)).status).toBe(200);
    const unlock = await h.call('/s/ops/unlock', {
      json: { password: 'pw' },
      headers: { origin: 'https://evil.example' },
    });
    expect(unlock.status).toBe(403);
    const adminDelete = await h.admin('/api/admin/surveys/ops?confirm=ops', {
      method: 'DELETE',
      headers: { origin: 'https://evil.example' },
    });
    expect(adminDelete.status).toBe(403);
    expect((await h.call('/s/ops', { headers: { origin: 'https://evil.example' } })).status).toBe(200);
  });
});

describe('SameSite=Lax でも、他サイトからは書き込めない', () => {
  it('他サイトのフォームの POST（クッキーは付く）は、ヘッダーなし・他の Origin で、保存・提出・unlock・管理に届かない', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const jar = await enter(h, 'ops', 'pw');
    const forged = { cookie: jar.header(), headers: { origin: 'https://evil.example' }, csrf: false };
    for (const [method, path] of [
      ['PUT', '/api/s/ops/state'],
      ['POST', '/api/s/ops/submit'],
      ['POST', '/s/ops/unlock'],
    ] as const) {
      const r = await h.call(path, { ...forged, method, form: { password: 'pw' } });
      expect(r.status, path).toBe(403);
    }
    expect((await h.admin('/api/admin/surveys/ops/hide', { ...forged, method: 'POST', form: {} })).status).toBe(403);
    // Origin を付けない書き込み（古いブラウザ・サーバー間）でも、独自のヘッダーがなければ通らない
    expect((await h.call('/api/s/ops/submit', { cookie: jar.header(), form: { x: '1' }, csrf: false })).status).toBe(
      403,
    );
    expect(((await h.repo.listResponses('ops' as never)) ?? []).length).toBe(0);
    // 他サイトからの、リンクを開く操作（GET）は、入ったまま
    const page = await h.call('/s/ops', { cookie: jar.header(), headers: { 'sec-fetch-site': 'cross-site' } });
    expect(await page.text()).toContain('FAKE-ENGINE');
  });
});

describe('顧客に渡さないキー', () => {
  it('intent・purpose は、画面の HTML にも、回答者のどの応答にも出ない（管理者には見える）', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const jar = await enter(h, 'ops', 'pw');
    const responses: string[] = [];
    responses.push(await (await h.call('/s/ops', { cookie: jar.header() })).text());
    responses.push(await (await h.call('/api/s/ops/state', { cookie: jar.header() })).text());
    const saved = await h.call('/api/s/ops/state', {
      method: 'PUT',
      cookie: jar.header(),
      json: stateBody(someAnswers()),
    });
    responses.push(await saved.text());
    const submitted = await h.call('/api/s/ops/submit', {
      cookie: jar.header(),
      json: stateBody(someAnswers(), { finished: true }),
    });
    responses.push(await submitted.text());
    responses.push(await (await h.call('/api/s/ops/state', { cookie: jar.header() })).text());
    responses.push(await (await h.call('/s/ops')).text());
    for (const body of responses) for (const secret of SECRETS) expect(body).not.toContain(secret);

    const html = responses[0] ?? '';
    const live = jsonScript(html, 'oshiete-live');
    expect(live).toEqual({
      session: 'ops',
      api: '/api/s/ops',
      mode: 'host',
      share: 'distribute',
      deadline: null,
      respondent: { kind: 'anonymous' },
    });
    expect(jsonScript(html, 'oshiete-survey')).toMatchObject({ id: 'ops' });

    const admin = await (await h.admin('/api/admin/surveys/ops/responses')).text();
    expect(admin).toContain('SECRET-INTENT-TOOL');
  });
});

describe('往復：公開 → 回答 → 提出 → 集計 → CSV', () => {
  it('2 人の匿名の回答者の回答が、集計と表になる', async () => {
    const h = makeHarness();
    const pub = await publish(h, survey(), { share: 'distribute' });
    expect(pub).toMatchObject({ ok: true, created: true, url: `${ORIGIN}/s/ops`, effectiveStatus: 'open' });
    const password = String(pub.password);
    expect(password).toMatch(/^[a-z2-7]{4}(-[a-z2-7]{4}){3}$/);

    const one = await enter(h, 'ops', password);
    const two = await enter(h, 'ops', password);
    const state0 = await json(await h.call('/api/s/ops/state', { cookie: one.header() }));
    expect(state0).toMatchObject({
      state: null,
      meta: { closed: false, mode: 'host', share: 'distribute', submitted: false, expired: false },
    });

    // 回答者 1：途中保存 → 提出
    await h.call('/api/s/ops/state', {
      method: 'PUT',
      cookie: one.header(),
      json: stateBody(someAnswers({ memo: { value: '=HYPERLINK("http://evil")' } })),
    });
    h.advance(1000);
    const submitted = await json(
      await h.call('/api/s/ops/submit', {
        cookie: one.header(),
        json: stateBody(someAnswers({ memo: { value: '=HYPERLINK("http://evil")' } }), { finished: true }),
      }),
    );
    expect(submitted.ok).toBe(true);
    expect(submitted.submittedAt).toBe(h.now());
    // 回答者 2：途中のまま
    await h.call('/api/s/ops/state', {
      method: 'PUT',
      cookie: two.header(),
      json: stateBody({ tool: { value: 'paper' }, load: { value: 2 } }),
    });

    const mine = await json(await h.call('/api/s/ops/state', { cookie: one.header() }));
    expect(mine.meta).toMatchObject({ submitted: true });
    expect(mine.state).toMatchObject({ respondent: '田中', finished: true });

    const list = (await (await h.admin('/api/admin/surveys')).json()) as Record<string, unknown>[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'ops',
      share: 'distribute',
      status: 'open',
      effectiveStatus: 'open',
      hasPassword: true,
      respondents: { total: 2, submitted: 1, partial: 1 },
    });
    expect(JSON.stringify(list)).not.toContain(password);

    const responses = await json(await h.admin('/api/admin/surveys/ops/responses'));
    const rows = responses.responses as {
      rid: string;
      status: string;
      doc: { status: string; answers: { id: string }[] };
    }[];
    expect(rows.map((r) => r.status).sort()).toEqual(['partial', 'submitted']);
    expect(rows.every((r) => /^[0-9a-f]{8}$/.test(r.rid))).toBe(true);
    expect(rows.find((r) => r.status === 'submitted')?.doc.answers.length).toBeGreaterThan(3);

    const agg = await json(await h.admin('/api/admin/surveys/ops/aggregate'));
    expect(agg.respondents).toEqual({ total: 2, submitted: 1, partial: 1 });
    const questions = agg.questions as Record<string, unknown>[];
    const tool = questions.find((q) => q.id === 'tool');
    expect(tool).toMatchObject({ n: 2 });
    const counts = Object.fromEntries(
      ((tool?.options ?? []) as { id: string; count: number; percent: number }[]).map((o) => [
        o.id,
        [o.count, o.percent],
      ]),
    );
    expect(counts).toEqual({ excel: [1, 50], paper: [1, 50], other: [0, 0] });
    expect(questions.find((q) => q.id === 'load')).toMatchObject({ n: 2, average: 3, median: 3, min: 2, max: 4 });

    const csvRes = await h.admin('/api/admin/surveys/ops/table.csv');
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    expect(csvRes.headers.get('content-disposition')).toContain('attachment');
    const csv = await csvRes.text();
    const lines = csv.replace(/^\ufeff/, '').split('\r\n');
    expect(lines[0]).toBe('rid,status,submittedAt,tool,pain,load,memo,rk,mx,al,num');
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toMatch(/,=HYPERLINK/);
    expect(lines).toHaveLength(4); // 見出し・2 人・末尾の空
  });

  it('回答の削除は、rid で。回答だけが消える', async () => {
    const h = makeHarness();
    const { password } = await publish(h, survey());
    const jar = await enter(h, 'ops', String(password));
    await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    const before = (await json(await h.admin('/api/admin/surveys/ops/responses'))).responses as { rid: string }[];
    const rid = before[0]?.rid ?? '';
    expect((await h.admin('/api/admin/surveys/ops/responses/zzzzzzzz', { method: 'DELETE' })).status).toBe(404);
    expect((await h.admin(`/api/admin/surveys/ops/responses/${rid}`, { method: 'DELETE' })).status).toBe(200);
    expect(((await json(await h.admin('/api/admin/surveys/ops/responses'))).responses as unknown[]).length).toBe(0);
    expect((await h.admin('/api/admin/surveys')).status).toBe(200);
  });

  it('削除は ?confirm=<id> が要る。回答も消える', async () => {
    const h = makeHarness();
    const { password } = await publish(h, survey());
    const jar = await enter(h, 'ops', String(password));
    await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    expect((await h.admin('/api/admin/surveys/ops', { method: 'DELETE' })).status).toBe(400);
    expect((await h.admin('/api/admin/surveys/ops?confirm=nope', { method: 'DELETE' })).status).toBe(400);
    expect((await h.admin('/api/admin/surveys/ops?confirm=ops', { method: 'DELETE' })).status).toBe(200);
    expect((await h.call('/s/ops')).status).toBe(404);
    expect(await h.repo.listResponses('ops' as never)).toEqual([]);
  });
});

describe('公開・更新の規則', () => {
  it('パスワードは、作った応答に 1 回だけ。指定したものは返さない。--no-password は null', async () => {
    const h = makeHarness();
    const generated = await publish(h, survey());
    expect(typeof generated.password).toBe('string');
    const again = await publish(h, survey());
    expect(again).toMatchObject({ created: false });
    expect(again.password).toBeUndefined();
    const given = await publish(h, { ...survey(), id: 'given' }, { share: 'distribute', password: 'my-own' });
    expect(given.password).toBeUndefined();
    const none = await publish(h, { ...survey(), id: 'none' }, { share: 'distribute', noPassword: true });
    expect(none.password).toBeUndefined();
    const list = (await (await h.admin('/api/admin/surveys')).json()) as { id: string; hasPassword: boolean }[];
    expect(Object.fromEntries(list.map((s) => [s.id, s.hasPassword]))).toEqual({ ops: true, given: true, none: false });
    const reset = await json(await h.admin('/api/admin/surveys/ops/password', { json: {} }));
    expect(typeof reset.password).toBe('string');
    expect(reset.password).not.toBe(generated.password);
    // 保存されるのは、ハッシュだけ
    const stored = await h.repo.getSurvey('ops' as never);
    expect(stored?.passwordHash).toMatch(/^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(String(reset.password));
  });

  it('回答のある定義が変わると 409。force で上書き。回答がなければ、そのまま更新', async () => {
    const h = makeHarness();
    const { password } = await publish(h, survey());
    const changed = { ...survey(), title: '別の題' };
    expect((await publish(h, changed)).created).toBe(false); // 回答なし：そのまま
    const jar = await enter(h, 'ops', String(password));
    await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    const next = { ...survey(), title: 'さらに別の題' };
    const refused = await h.admin('/api/admin/surveys/ops', {
      method: 'PUT',
      json: { survey: next, share: 'distribute' },
    });
    expect(refused.status).toBe(409);
    expect(await json(refused)).toMatchObject({ ok: false, kind: 'definition-changed' });
    expect(
      (await h.admin('/api/admin/surveys/ops?force=1', { method: 'PUT', json: { survey: next, share: 'distribute' } }))
        .status,
    ).toBe(200);
    expect((await h.repo.getSurvey('ops' as never))?.title).toBe('さらに別の題');
    // 同じ定義（intent だけの違い）は、hash が同じ：409 にしない
    const intentOnly = { ...next, purpose: '別の目的' };
    expect(
      (await h.admin('/api/admin/surveys/ops', { method: 'PUT', json: { survey: intentOnly, share: 'distribute' } }))
        .status,
    ).toBe(200);
  });

  it('share は、作ったあと変えられない（409）。collaborate も公開できる', async () => {
    const h = makeHarness();
    await publish(h, survey(), { share: 'distribute' });
    const r = await h.admin('/api/admin/surveys/ops', {
      method: 'PUT',
      json: { survey: survey(), share: 'collaborate' },
    });
    expect(r.status).toBe(409);
    expect(await json(r)).toMatchObject({ kind: 'share-changed' });
  });

  it('入力の誤りは 400：定義・share・id の食い違い・パスワード・期限', async () => {
    const h = makeHarness();
    const put = (body: unknown, id = 'ops') => h.admin(`/api/admin/surveys/${id}`, { method: 'PUT', json: body });
    expect((await put({ survey: { id: 'ops' }, share: 'distribute' })).status).toBe(400);
    expect((await put({ survey: survey(), share: 'everyone' })).status).toBe(400);
    expect((await put({ survey: survey(), share: 'distribute' }, 'other')).status).toBe(400);
    expect((await put({ survey: survey(), share: 'distribute', password: 'a', noPassword: true })).status).toBe(400);
    expect((await put({ survey: survey(), share: 'distribute', deadline: 'tomorrow' })).status).toBe(400);
    expect((await put({ survey: survey(), share: 'distribute', deadline: '2026-12-31T00:00:00+09:00' })).status).toBe(
      200,
    );
    expect((await h.admin('/api/admin/surveys/Bad_ID', { method: 'PUT', json: {} })).status).toBe(400);
    const notJson = await h.admin('/api/admin/surveys/ops', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{',
    } as never);
    expect(notJson.status).toBe(400);
  });

  it('大きすぎる本文は 413', async () => {
    const h = makeHarness();
    const huge = { ...survey(), description: 'x'.repeat(3 * 1024 * 1024) };
    const r = await h.admin('/api/admin/surveys/ops', { method: 'PUT', json: { survey: huge, share: 'distribute' } });
    expect(r.status).toBe(413);
  });
});

describe('公開の状態：公開中・参照のみ・閲覧禁止', () => {
  async function opened() {
    const h = makeHarness();
    const { password } = await publish(h, survey());
    const jar = await enter(h, 'ops', String(password));
    await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    return { h, jar, password: String(password) };
  }

  it('参照のみ：入れて自分の回答を読める。保存・提出は 409。一言を出す。再開で書ける', async () => {
    const { h, jar, password } = await opened();
    const closed = await json(
      await h.admin('/api/admin/surveys/ops/close', { json: { message: 'ご協力ありがとうございました' } }),
    );
    expect(closed).toMatchObject({ ok: true, status: 'closed', effectiveStatus: 'closed' });
    expect((await h.call('/s/ops', { cookie: jar.header() })).status).toBe(200);
    expect((await h.call('/s/ops/unlock', { json: { password } })).status).toBe(200);
    const state = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
    expect(state.meta).toMatchObject({ closed: true, closeMessage: 'ご協力ありがとうございました', expired: false });
    expect(state.state).not.toBeNull();
    for (const [method, path] of [
      ['PUT', '/api/s/ops/state'],
      ['POST', '/api/s/ops/submit'],
    ] as const) {
      const r = await h.call(path, {
        method,
        cookie: jar.header(),
        json: stateBody(someAnswers({ tool: { value: 'paper' } })),
      });
      expect(r.status, path).toBe(409);
      expect(await json(r)).toMatchObject({ ok: false, kind: 'closed' });
    }
    const unchanged = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
    expect(unchanged.state).toMatchObject({ answers: { tool: { value: 'excel' } } });
    const reopened = await json(await h.admin('/api/admin/surveys/ops/open', { json: {} }));
    expect(reopened).toMatchObject({ status: 'open', effectiveStatus: 'open' });
    expect(
      (await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) }))
        .status,
    ).toBe(200);
  });

  it('閲覧禁止：存在しないアンケートと、同じ 404（画面・API・unlock）。回答は残り、管理者には見える', async () => {
    const { h, jar, password } = await opened();
    const hidden = await json(await h.admin('/api/admin/surveys/ops/hide', { json: {} }));
    expect(hidden).toMatchObject({ status: 'hidden', effectiveStatus: 'hidden' });

    const same = async (a: Response, b: Response) => {
      expect(a.status).toBe(404);
      expect(b.status).toBe(404);
      expect(await a.text()).toBe(await b.text());
    };
    await same(await h.call('/s/ops'), await h.call('/s/missing'));
    await same(await h.call('/s/ops', { cookie: jar.header() }), await h.call('/s/missing'));
    await same(
      await h.call('/s/ops/unlock', { json: { password } }),
      await h.call('/s/missing/unlock', { json: { password } }),
    );
    await same(
      await h.call('/s/ops/unlock', { form: { password } }),
      await h.call('/s/missing/unlock', { form: { password } }),
    );
    await same(
      await h.call('/api/s/ops/state', { cookie: jar.header() }),
      await h.call('/api/s/missing/state', { cookie: jar.header() }),
    );
    await same(
      await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody({}) }),
      await h.call('/api/s/missing/state', { method: 'PUT', cookie: jar.header(), json: stateBody({}) }),
    );
    // 間違ったパスワードでも、存在を知らせない
    await same(
      await h.call('/s/ops/unlock', { json: { password: 'wrong' } }),
      await h.call('/s/missing/unlock', { json: { password: 'wrong' } }),
    );

    const list = (await (await h.admin('/api/admin/surveys')).json()) as {
      effectiveStatus: string;
      respondents: { total: number };
    }[];
    expect(list[0]).toMatchObject({ effectiveStatus: 'hidden', respondents: { total: 1 } });
    expect((await h.admin('/api/admin/surveys/ops/aggregate')).status).toBe(200);
    expect((await h.admin('/api/admin/surveys/ops/table.csv')).status).toBe(200);

    await h.admin('/api/admin/surveys/ops/close', { json: {} });
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(200);
    await h.admin('/api/admin/surveys/ops/open', { json: {} });
    const back = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
    expect(back.state).toMatchObject({ answers: { tool: { value: 'excel' } } });
  });

  it('期限：過ぎたら参照のみ（409・expired）。期限の変更で、再び書ける。null で期限なし', async () => {
    const h = makeHarness();
    const { password } = await publish(h, survey(), { share: 'distribute', deadline: '2026-12-06T01:00:00Z' });
    const jar = await enter(h, 'ops', String(password));
    const put = () =>
      h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    expect((await put()).status).toBe(200);
    expect((await json(await h.call('/api/s/ops/state', { cookie: jar.header() }))).meta).toMatchObject({
      deadline: '2026-12-06T01:00:00.000Z',
      closed: false,
    });
    h.advance(60 * 60 * 1000);
    expect((await put()).status).toBe(409);
    const state = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
    expect(state.meta).toMatchObject({ closed: true, expired: true, closeMessage: '' });
    const listed = (await (await h.admin('/api/admin/surveys')).json()) as Record<string, unknown>[];
    expect(listed[0]).toMatchObject({ status: 'open', effectiveStatus: 'closed', expired: true });
    // 期限は過ぎたまま再開しても、まだ参照のみ
    expect(await json(await h.admin('/api/admin/surveys/ops/open', { json: {} }))).toMatchObject({
      status: 'open',
      effectiveStatus: 'closed',
    });
    expect(
      await json(await h.admin('/api/admin/surveys/ops/open', { json: { deadline: '2027-01-01T00:00:00Z' } })),
    ).toMatchObject({ effectiveStatus: 'open' });
    expect((await put()).status).toBe(200);
    expect(await json(await h.admin('/api/admin/surveys/ops/open', { json: { deadline: null } }))).toMatchObject({
      deadline: null,
    });
    h.advance(1000 * 60 * 60 * 24 * 20);
    expect((await put()).status).toBe(200);
  });

  it('共同回答：回答者の画面は同じ（live.share が collaborate）。配布用の state は 404。配布では room が 404', async () => {
    const h = makeHarness();
    const { password } = await publish(h, survey(), { share: 'collaborate' });
    const jar = await enter(h, 'ops', String(password));
    const page = await h.call('/s/ops', { cookie: jar.header() });
    expect(page.status).toBe(200);
    expect(jsonScript(await page.text(), 'oshiete-live')).toMatchObject({
      api: '/api/s/ops',
      mode: 'host',
      share: 'collaborate',
    });
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(404);
    expect(
      (await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) }))
        .status,
    ).toBe(404);

    const other = makeHarness();
    const { password: pw } = await publish(other, { ...survey(), id: 'dist' });
    const jar2 = await enter(other, 'dist', String(pw));
    expect((await other.call('/api/s/dist/room', { cookie: jar2.header() })).status).toBe(404);
    expect((await other.call('/api/s/dist/room/events', { cookie: jar2.header() })).status).toBe(404);
    expect((await other.call('/api/s/dist/room/ops', { cookie: jar2.header(), json: { ops: [] } })).status).toBe(404);
  });
});

describe('応答の守り', () => {
  it('どの応答も no-store・nosniff。入口は、アンケートを知らせない。静的アセットは公開', async () => {
    const h = makeHarness();
    const { password } = await publish(h, survey());
    const jar = await enter(h, 'ops', String(password));
    const paths: [string, Record<string, string>][] = [
      ['/', {}],
      ['/s/ops', {}],
      ['/s/ops', { cookie: jar.header() }],
      ['/s/missing', {}],
      ['/api/s/ops/state', { cookie: jar.header() }],
      ['/api/s/ops/state', {}],
      ['/api/nothing', {}],
    ];
    for (const [path, headers] of paths) {
      const res = await h.call(path, { headers });
      expect(res.headers.get('cache-control'), path).toBe('no-store');
      expect(res.headers.get('x-content-type-options'), path).toBe('nosniff');
      // no-referrer にすると、Chrome は同じオリジンのフォームの POST に `Origin: null` を付け、入力画面から入れなくなる
      expect(res.headers.get('referrer-policy'), path).toBe('same-origin');
    }
    const admin = await h.admin('/api/admin/surveys');
    expect(admin.headers.get('cache-control')).toBe('no-store');
    const root = await (await h.call('/')).text();
    expect(root).not.toContain('ops');
    const page = await h.call('/s/ops', { cookie: jar.header() });
    const csp = page.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    const mermaid = await h.call('/vendor/mermaid.min.js');
    expect(mermaid.status).toBe(200);
    expect(mermaid.headers.get('content-type')).toContain('javascript');
  });

  it('壊れた本文・不正な id は 400/404（500 にならない）', async () => {
    const h = makeHarness();
    const { password } = await publish(h, survey());
    const jar = await enter(h, 'ops', String(password));
    const bad = await h.app.request(`${ORIGIN}/api/s/ops/state`, {
      method: 'PUT',
      headers: { cookie: jar.header(), 'x-requested-with': 'oshiete', 'content-type': 'application/json' },
      body: '{not json',
    });
    expect(bad.status).toBe(400);
    expect((await h.call('/s/UPPER')).status).toBe(404);
    expect((await h.call('/s/..%2Fetc')).status).toBe(404);
    const invalidAnswer = await h.call('/api/s/ops/state', {
      method: 'PUT',
      cookie: jar.header(),
      json: { answers: { tool: { value: { x: {} } } } },
    });
    expect(invalidAnswer.status).toBe(400);
  });
});

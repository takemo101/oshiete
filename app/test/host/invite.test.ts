// 招待モード（access: 'invite'）：記名・URL だけで入る。偽の時計・偽の乱数で、API の振る舞いを確かめる。
import { describe, expect, it, vi } from 'vitest';
import { parseInviteId, pidOfInvite } from '../../src/shared';
import { demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { jsonScript } from '../support/public-dir';
import { type Harness, Jar, json, makeHarness, ORIGIN, publish, seededRandom } from './harness';

const survey = () => ({ ...demoSurvey(), id: 'ops' });
const INVITE_COOKIE = 'oshiete_i_ops';
const TOKEN_URL = /^https:\/\/oshiete\.test\/s\/ops\/i\/([A-Za-z0-9_-]{43})$/;

const inviteHarness = () => makeHarness({ random: seededRandom(7) });

async function publishInvite(h: Harness, extra: Record<string, unknown> = {}, id = 'ops') {
  return publish(h, { ...survey(), id }, { share: 'distribute', access: 'invite', ...extra });
}

interface Issued {
  id: string;
  name: string;
  url: string;
  expiresAt: string | null;
}
async function addInvites(
  h: Harness,
  names: string[],
  extra: Record<string, unknown> = {},
  id = 'ops',
): Promise<Issued[]> {
  const res = await h.admin(`/api/admin/surveys/${id}/invites`, { json: { names, ...extra } });
  if (res.status !== 201) throw new Error(`招待者を追加できません: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { invites: Issued[] }).invites;
}

const pathOf = (url: string): string => new URL(url).pathname;
const tokenOf = (url: string): string => /\/i\/([A-Za-z0-9_-]{43})$/.exec(url)?.[1] ?? '';

/** URL を開いて、クッキーを受け取る */
async function enter(h: Harness, url: string): Promise<Jar> {
  const res = await h.call(pathOf(url));
  expect(res.status).toBe(303);
  return new Jar().take(res);
}

const putState = (h: Harness, jar: Jar, answers = someAnswers(), extra: Record<string, unknown> = {}) =>
  h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(answers, extra) });
const submit = (h: Harness, jar: Jar, answers = someAnswers()) =>
  h.call('/api/s/ops/submit', { cookie: jar.header(), json: stateBody(answers, { finished: true }) });

describe('公開：access', () => {
  it('invite で公開できる。パスワードは、ない（指定しても無視・誰も知らないハッシュ・hasPassword:false）', async () => {
    const h = inviteHarness();
    const pub = await publishInvite(h, { password: 'ignored-pw' });
    expect(pub).toMatchObject({ ok: true, created: true, access: 'invite', effectiveStatus: 'open' });
    expect(pub.password).toBeUndefined();
    const stored = await h.repo.getSurvey('ops' as never);
    expect(stored?.access).toBe('invite');
    expect(stored?.passwordHash).toMatch(/^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    const list = (await (await h.admin('/api/admin/surveys')).json()) as Record<string, unknown>[];
    expect(list[0]).toMatchObject({
      access: 'invite',
      hasPassword: false,
      invites: { total: 0, unopened: 0, opened: 0, answering: 0, submitted: 0, revoked: 0, expired: 0 },
    });
    const one = await json(await h.admin('/api/admin/surveys/ops'));
    expect(one).toMatchObject({ id: 'ops', access: 'invite', hasPassword: false });
  });

  it('password（既定）のアンケートには、access:"password" だけで、invites はない', async () => {
    const h = inviteHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const one = await json(await h.admin('/api/admin/surveys/ops'));
    expect(one).toMatchObject({ access: 'password', hasPassword: true });
    expect(one.invites).toBeUndefined();
  });

  it('collaborate との組み合わせは 400。access の値の誤りも 400。作ったあとの変更は 409', async () => {
    const h = inviteHarness();
    const put = (body: unknown) => h.admin('/api/admin/surveys/ops', { method: 'PUT', json: body });
    expect((await put({ survey: survey(), share: 'collaborate', access: 'invite' })).status).toBe(400);
    expect((await put({ survey: survey(), share: 'distribute', access: 'anyone' })).status).toBe(400);
    expect(await h.repo.getSurvey('ops' as never)).toBeUndefined();
    await publishInvite(h);
    const changed = await put({ survey: survey(), share: 'distribute', access: 'password', password: 'pw' });
    expect(changed.status).toBe(409);
    expect(await json(changed)).toMatchObject({ kind: 'access-changed' });
    // access を省いた更新は、そのまま（招待のまま）
    expect((await put({ survey: { ...survey(), title: '改題' }, share: 'distribute' })).status).toBe(200);
    expect((await h.repo.getSurvey('ops' as never))?.access).toBe('invite');
    const reverse = inviteHarness();
    await publish(reverse, survey(), { share: 'distribute', password: 'pw' });
    const toInvite = await reverse.admin('/api/admin/surveys/ops', {
      method: 'PUT',
      json: { survey: survey(), share: 'distribute', access: 'invite' },
    });
    expect(toInvite.status).toBe(409);
  });

  it('招待のアンケートに、パスワードの変更・unlock はない', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const change = await h.admin('/api/admin/surveys/ops/password', { json: { password: 'x' } });
    expect(change.status).toBe(409);
    expect(await json(change)).toMatchObject({ kind: 'not-password-survey' });
    const asJson = await h.call('/s/ops/unlock', { json: { password: 'x' } });
    const asForm = await h.call('/s/ops/unlock', { form: { password: 'x' } });
    const missing = await h.call('/s/none/unlock', { json: { password: 'x' } });
    expect(asJson.status).toBe(404);
    expect(asForm.status).toBe(404);
    expect(await asJson.text()).toBe(await missing.text());
  });
});

describe('招待者の追加・一覧', () => {
  it('URL は追加の応答だけ（201）。一覧には、token も URL も出ない。保存されるのは、ハッシュだけ', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a, b] = await addInvites(h, ['  山田 太郎  ', '佐藤'], { expiresAt: '2026-12-31T00:00:00+09:00' });
    expect(a).toMatchObject({ name: '山田 太郎', expiresAt: '2026-12-30T15:00:00.000Z' });
    expect(a?.url).toMatch(TOKEN_URL);
    expect(a?.id).toMatch(/^inv_[0-9a-f]{32}$/);
    expect(b?.name).toBe('佐藤');
    expect(tokenOf(a?.url ?? '')).not.toBe(tokenOf(b?.url ?? ''));

    const list = await h.admin('/api/admin/surveys/ops/invites');
    const text = await list.text();
    for (const i of [a, b]) {
      expect(text).not.toContain(tokenOf(i?.url ?? ''));
      expect(text).not.toContain('/i/');
    }
    expect(JSON.parse(text)).toEqual({
      invites: [
        {
          id: a?.id,
          name: '山田 太郎',
          status: 'unopened',
          createdAt: h.now(),
          expiresAt: '2026-12-30T15:00:00.000Z',
          firstOpenedAt: null,
          lastOpenedAt: null,
          openCount: 0,
          submittedAt: null,
          revokedAt: null,
        },
        expect.objectContaining({ id: b?.id, name: '佐藤', expiresAt: '2026-12-30T15:00:00.000Z' }),
      ],
    });
    const stored = JSON.stringify(await h.repo.listInvites('ops' as never));
    for (const i of [a, b]) expect(stored).not.toContain(tokenOf(i?.url ?? ''));
    expect(stored).toMatch(/"tokenHash":"[0-9a-f]{64}"/);
    const row = await json(await h.admin('/api/admin/surveys/ops'));
    expect(row.invites).toMatchObject({ total: 2, unopened: 2 });
  });

  it('名前の不正は 400（該当の名前つき）、重複は 409（重複した名前つき）：どちらも、1 人も作らない', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    await addInvites(h, ['既存']);
    const post = (names: unknown) => h.admin('/api/admin/surveys/ops/invites', { json: { names } });
    const bad = await post(['正常', '', '長'.repeat(61), 'a\nb', 'x\u202ey', 42]);
    expect(bad.status).toBe(400);
    const badBody = await json(bad);
    expect(badBody).toMatchObject({ ok: false, kind: 'invalid-name' });
    expect(badBody.names).toEqual(['', '長'.repeat(61), 'a\nb', 'x\u202ey', '42']);
    expect(typeof badBody.message).toBe('string');
    expect(badBody.message).toBe(badBody.error);

    const dup = await post(['新人', '既存', '同じ', ' 同じ ', '別']);
    expect(dup.status).toBe(409);
    const dupBody = await json(dup);
    expect(dupBody).toMatchObject({ kind: 'duplicate-name' });
    expect([...(dupBody.names as string[])].sort()).toEqual(['同じ', '既存']);
    expect((await h.repo.listInvites('ops' as never)).map((i) => i.name)).toEqual(['既存']);

    expect((await post([])).status).toBe(400);
    expect((await post('山田')).status).toBe(400);
    expect(
      (await h.admin('/api/admin/surveys/ops/invites', { json: { names: ['a'], expiresAt: 'soon' } })).status,
    ).toBe(400);
  });

  it('1 回に 200 人・1 アンケートに 1000 人まで', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const names = (from: number, n: number) => Array.from({ length: n }, (_, i) => `人${from + i}`);
    const post = (list: string[]) => h.admin('/api/admin/surveys/ops/invites', { json: { names: list } });
    expect((await post(names(0, 201))).status).toBe(400);
    for (let k = 0; k < 5; k++) expect((await post(names(k * 200, 200))).status).toBe(201);
    const over = await post(['もう一人']);
    expect(over.status).toBe(409);
    expect(await json(over)).toMatchObject({ kind: 'invite-limit' });
    expect((await h.repo.listInvites('ops' as never)).length).toBe(1000);
  });

  it('パスワードのアンケートへの招待 API は 409（not-invite-survey）。ないアンケートは 404・ない招待者は 404', async () => {
    const h = inviteHarness();
    await publish(h, survey(), { share: 'distribute', password: 'pw' });
    const r = await h.admin('/api/admin/surveys/ops/invites', { json: { names: ['a'] } });
    expect(r.status).toBe(409);
    expect(await json(r)).toMatchObject({ kind: 'not-invite-survey' });
    expect((await h.admin('/api/admin/surveys/ops/invites')).status).toBe(409);
    expect((await h.admin('/api/admin/surveys/none/invites', { json: { names: ['a'] } })).status).toBe(404);
    await publishInvite(h, {}, 'inv');
    for (const [method, path] of [
      ['POST', '/api/admin/surveys/inv/invites/inv_00000000000000000000000000000000/reissue'],
      ['POST', '/api/admin/surveys/inv/invites/inv_00000000000000000000000000000000/revoke'],
      ['DELETE', '/api/admin/surveys/inv/invites/inv_00000000000000000000000000000000'],
      ['PATCH', '/api/admin/surveys/inv/invites/not-an-id'],
    ] as const) {
      const res = await h.admin(path, { method, json: { name: 'x' } });
      expect(res.status, path).toBe(404);
      expect(await json(res)).toMatchObject({ kind: 'invite-not-found' });
    }
  });

  it('招待の API は、管理者だけ（認証なし・招待者のクッキーでは 401）', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    const jar = await enter(h, a?.url ?? '');
    for (const [method, path] of [
      ['GET', '/api/admin/surveys/ops/invites'],
      ['POST', '/api/admin/surveys/ops/invites'],
      ['POST', `/api/admin/surveys/ops/invites/${a?.id}/reissue`],
      ['DELETE', `/api/admin/surveys/ops/invites/${a?.id}`],
    ] as const) {
      const body = method === 'GET' ? {} : { json: { names: ['x'] } };
      expect((await h.call(path, { method, ...body })).status, path).toBe(401);
      expect((await h.call(path, { method, ...body, cookie: jar.header() })).status, path).toBe(401);
    }
  });
});

describe('URL で入る', () => {
  it('303 で token の無い URL へ。クッキー・no-store・no-referrer。開いた記録が付く', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    const res = await h.call(pathOf(a?.url ?? ''));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/s/ops');
    expect(res.headers.get('location')).not.toContain(tokenOf(a?.url ?? ''));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${INVITE_COOKIE}=`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Secure/i); // 試験の URL は https
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
    expect(cookie).not.toContain(tokenOf(a?.url ?? ''));

    h.advance(5000);
    await h.call(pathOf(a?.url ?? ''));
    const [row] = (
      (await (await h.admin('/api/admin/surveys/ops/invites')).json()) as { invites: Record<string, unknown>[] }
    ).invites;
    expect(row).toMatchObject({ status: 'opened', openCount: 2 });
    expect(row?.firstOpenedAt).not.toBe(row?.lastOpenedAt);
  });

  it('手元の http では、Secure を付けない（host dev）', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    const res = await h.app.request(`http://127.0.0.1:8787${pathOf(a?.url ?? '')}`);
    expect(res.status).toBe(303);
    expect(res.headers.get('set-cookie') ?? '').not.toMatch(/Secure/i);
  });

  it('クッキーの期限は、その人の期限（招待者かアンケートの、早いほう）。なければ 30 日', async () => {
    const h = inviteHarness();
    await publishInvite(h, { deadline: '2026-12-06T10:00:00Z' });
    const [a, b] = await addInvites(h, ['早い', '遅い']);
    await h.admin(`/api/admin/surveys/ops/invites/${a?.id}`, {
      method: 'PATCH',
      json: { expiresAt: '2026-12-06T01:00:00Z' },
    });
    const age = async (url: string) =>
      /Max-Age=(\d+)/.exec((await h.call(pathOf(url))).headers.get('set-cookie') ?? '')?.[1];
    expect(await age(a?.url ?? '')).toBe(String(3600));
    expect(await age(b?.url ?? '')).toBe(String(10 * 3600));
  });

  it('クッキーがあれば画面（記名・名前つき）。なければ、中立の案内（フォームなし・題なし）', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田 <太郎>']);
    const prompt = await h.call('/s/ops');
    expect(prompt.status).toBe(200);
    const promptHtml = await prompt.text();
    expect(promptHtml).toContain('招待されたリンクから開いてください');
    expect(promptHtml).not.toContain('<form');
    expect(promptHtml).not.toContain('<input');
    expect(promptHtml).not.toContain('業務ヒアリング');

    const jar = await enter(h, a?.url ?? '');
    const page = await h.call('/s/ops', { cookie: jar.header() });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(jsonScript(html, 'oshiete-live')).toEqual({
      session: 'ops',
      api: '/api/s/ops',
      mode: 'host',
      share: 'distribute',
      deadline: null,
      respondent: { kind: 'invite', name: '山田 <太郎>' },
    });
    expect(html).not.toContain('<太郎>');
    expect(html).not.toContain('SECRET-');
    expect(html).not.toContain(tokenOf(a?.url ?? ''));
  });

  it('回答は pid＝招待者の ID（記名）。保存・提出・直して再提出。回答者名は、招待者の名前に固定', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a, b] = await addInvites(h, ['山田', '佐藤']);
    const jar = await enter(h, a?.url ?? '');
    const other = await enter(h, b?.url ?? '');
    expect((await putState(h, jar, someAnswers(), { respondent: 'なりすまし' })).status).toBe(200);
    const mine = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
    expect(mine).toMatchObject({
      state: { respondent: '山田' },
      meta: { submitted: false, closed: false, mode: 'host' },
    });
    expect((await submit(h, jar)).status).toBe(200);
    h.advance(1000);
    expect((await putState(h, jar, someAnswers({ tool: { value: 'paper' } }))).status).toBe(200);
    expect((await submit(h, jar, someAnswers({ tool: { value: 'paper' } }))).status).toBe(200);
    const again = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
    expect(again).toMatchObject({ state: { answers: { tool: { value: 'paper' } } }, meta: { submitted: true } });
    // 別の招待者の回答は、別
    expect((await json(await h.call('/api/s/ops/state', { cookie: other.header() }))).state).toBeNull();

    const parsed = parseInviteId(a?.id);
    expect(parsed.ok && (await h.repo.getResponse('ops' as never, pidOfInvite(parsed.value)))).toBeTruthy();
  });

  it('管理者の一覧・集計・CSV に、名前が出る（rid＝招待者の ID）。配布（password）のアンケートは、匿名のまま', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a, b] = await addInvites(h, ['山田', '佐藤']);
    const jar = await enter(h, a?.url ?? '');
    await putState(h, jar, someAnswers({ memo: { value: '=cmd()' } }));
    await submit(h, jar, someAnswers({ memo: { value: '=cmd()' } }));
    const jar2 = await enter(h, b?.url ?? '');
    await putState(h, jar2, { tool: { value: 'paper' } });

    const res = await json(await h.admin('/api/admin/surveys/ops/responses'));
    const rows = res.responses as {
      rid: string;
      name?: string;
      status: string;
      doc: { respondent?: { name: string } };
    }[];
    expect(rows.map((r) => [r.rid, r.name, r.status])).toEqual([
      [a?.id, '山田', 'submitted'],
      [b?.id, '佐藤', 'partial'],
    ]);
    expect(rows[0]?.doc.respondent).toEqual({ name: '山田' });

    const agg = await json(await h.admin('/api/admin/surveys/ops/aggregate'));
    const memo = (agg.questions as { id: string; texts: { respondent: string }[] }[]).find((q) => q.id === 'memo');
    expect(memo?.texts.map((t) => t.respondent)).toEqual(['山田']);

    const csv = (await (await h.admin('/api/admin/surveys/ops/table.csv')).text()).replace(/^\ufeff/, '').split('\r\n');
    expect(csv[0]?.startsWith('rid,名前,status,submittedAt,tool')).toBe(true);
    expect(csv[1]?.startsWith(`${a?.id},山田,submitted,`)).toBe(true);
    expect(csv[2]?.startsWith(`${b?.id},佐藤,partial,`)).toBe(true);
    expect(csv.join('\n')).toContain("'=cmd()");

    // 状態の導出
    const inv = (
      (await (await h.admin('/api/admin/surveys/ops/invites')).json()) as {
        invites: { name: string; status: string; submittedAt: string | null }[];
      }
    ).invites;
    expect(inv.map((i) => [i.name, i.status, i.submittedAt !== null])).toEqual([
      ['山田', 'submitted', true],
      ['佐藤', 'answering', false],
    ]);
    expect((await json(await h.admin('/api/admin/surveys/ops'))).invites).toMatchObject({
      total: 2,
      submitted: 1,
      answering: 1,
    });

    const plain = inviteHarness();
    await publish(plain, survey(), { share: 'distribute', password: 'pw' });
    const csvPlain = (await (await plain.admin('/api/admin/surveys/ops/table.csv')).text()).replace(/^\ufeff/, '');
    expect(csvPlain.startsWith('rid,status,')).toBe(true);
  });

  it('書き出し（definition・html）に、招待者の名前・token が混ざらない', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['秘密の名前']);
    const jar = await enter(h, a?.url ?? '');
    await submit(h, jar);
    for (const path of ['definition', 'html']) {
      const text = await (await h.admin(`/api/admin/surveys/ops/${path}`)).text();
      expect(text, path).not.toContain('秘密の名前');
      expect(text, path).not.toContain(tokenOf(a?.url ?? ''));
      expect(text, path).not.toContain(a?.id ?? '?');
    }
  });
});

describe('無効な URL：どれも同じ中立の 404。失敗は、IP ごとに間引く', () => {
  it('知らない・形が不正・別のアンケートの token・存在しない／閲覧禁止のアンケート：同じ応答', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    await publishInvite(h, {}, 'other');
    const [a] = await addInvites(h, ['山田']);
    const [x] = await addInvites(h, ['別の人'], {}, 'other');
    const valid = tokenOf(a?.url ?? '');
    const cases = [
      `/s/ops/i/${'A'.repeat(43)}`,
      '/s/ops/i/short',
      `/s/ops/i/${valid}x`,
      `/s/ops/i/${valid.slice(0, 42)}`,
      `/s/ops/i/${tokenOf(x?.url ?? '')}`, // 別のアンケートの token
      `/s/missing/i/${valid}`,
      `/s/BAD_ID/i/${valid}`,
    ];
    const bodies = new Set<string>();
    for (const [i, path] of cases.entries()) {
      const res = await h.call(path, { ip: `ip-${i}` });
      expect(res.status, path).toBe(404);
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('referrer-policy'), path).toBe('no-referrer');
      const text = await res.text();
      expect(text).not.toContain(valid);
      bodies.add(text);
    }
    expect(bodies.size).toBe(1);
    expect([...bodies][0]).toContain('このリンクは使えません');
    // 閲覧禁止：有効な token でも、同じ 404
    await h.admin('/api/admin/surveys/ops/hide', { json: {} });
    const hidden = await h.call(pathOf(a?.url ?? ''), { ip: 'fresh' });
    expect(hidden.status).toBe(404);
    expect([await hidden.text()]).toEqual([...bodies]);
  });

  it('失敗は IP ごとに 10 分で 5 回まで。超えると 429（有効な token でも）。別の IP・窓が過ぎれば戻る', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    for (let i = 0; i < 5; i++) expect((await h.call(`/s/ops/i/${'B'.repeat(43)}`)).status).toBe(404);
    const blocked = await h.call(pathOf(a?.url ?? ''));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('set-cookie')).toBeNull();
    expect((await h.call(pathOf(a?.url ?? ''), { ip: 'elsewhere' })).status).toBe(303);
    h.advance(10 * 60 * 1000 + 1);
    expect((await h.call(pathOf(a?.url ?? ''))).status).toBe(303);
  });

  it('成功は、失敗に数えない（何度開いても、429 にならない）', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    for (let i = 0; i < 12; i++) expect((await h.call(pathOf(a?.url ?? ''))).status).toBe(303);
  });
});

describe('再発行・取り消し・変更・削除', () => {
  it('再発行：旧 URL は 404、旧クッキーは使えない。新 URL で、回答は残る。開封の記録はリセット', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    const jar = await enter(h, a?.url ?? '');
    await putState(h, jar);
    const re = await h.admin(`/api/admin/surveys/ops/invites/${a?.id}/reissue`, { json: {} });
    expect(re.status).toBe(200);
    const issued = (await re.json()) as { id: string; name: string; url: string };
    expect(issued).toMatchObject({ id: a?.id, name: '山田' });
    expect(issued.url).toMatch(TOKEN_URL);
    expect(issued.url).not.toBe(a?.url);

    expect((await h.call(pathOf(a?.url ?? ''))).status).toBe(404);
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(401);
    expect((await h.call('/s/ops', { cookie: jar.header() })).status).toBe(200);
    expect(await (await h.call('/s/ops', { cookie: jar.header() })).text()).toContain(
      '招待されたリンクから開いてください',
    );

    const [row] = (
      (await (await h.admin('/api/admin/surveys/ops/invites')).json()) as { invites: Record<string, unknown>[] }
    ).invites;
    expect(row).toMatchObject({ status: 'answering', openCount: 0, firstOpenedAt: null, lastOpenedAt: null });

    const fresh = await enter(h, issued.url);
    const state = await json(await h.call('/api/s/ops/state', { cookie: fresh.header() }));
    expect(state.state).toMatchObject({ answers: { tool: { value: 'excel' } } });
  });

  it('取り消し：URL は 403 の専用ページ（再発行で戻せる）。クッキーは効かない。回答は残る。何度でも', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    const jar = await enter(h, a?.url ?? '');
    await putState(h, jar);
    const revoke = () => h.admin(`/api/admin/surveys/ops/invites/${a?.id}/revoke`, { method: 'POST', json: {} });
    expect(await json(await revoke())).toEqual({ ok: true });
    expect((await revoke()).status).toBe(200);

    const page = await h.call(pathOf(a?.url ?? ''));
    expect(page.status).toBe(403);
    expect(page.headers.get('set-cookie')).toBeNull();
    expect(await page.text()).toContain('取り消されました');
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(401);
    expect((await putState(h, jar)).status).toBe(401);
    expect((await submit(h, jar)).status).toBe(401);
    const rows = (await json(await h.admin('/api/admin/surveys/ops/responses'))).responses as unknown[];
    expect(rows).toHaveLength(1);
    const [row] = (
      (await (await h.admin('/api/admin/surveys/ops/invites')).json()) as { invites: Record<string, unknown>[] }
    ).invites;
    expect(row).toMatchObject({ status: 'revoked' });
    expect(row?.revokedAt).toBeTruthy();

    const re = (await (await h.admin(`/api/admin/surveys/ops/invites/${a?.id}/reissue`, { json: {} })).json()) as {
      url: string;
    };
    expect(await enter(h, re.url)).toBeTruthy();
    const [again] = (
      (await (await h.admin('/api/admin/surveys/ops/invites')).json()) as { invites: Record<string, unknown>[] }
    ).invites;
    expect(again).toMatchObject({ status: 'answering', revokedAt: null });
  });

  it('取り消しは、token の版が上がっていなくても効く（毎回、保存された行の revokedAt を見る）', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田']);
    const jar = await enter(h, a?.url ?? '');
    const row = (await h.repo.listInvites('ops' as never))[0];
    if (row === undefined) throw new Error('招待者がいません');
    await h.repo.updateInvite({ ...row, revokedAt: h.now() });
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(401);
    expect((await h.call('/s/ops', { cookie: jar.header() })).status).toBe(200);
    expect(await (await h.call('/s/ops', { cookie: jar.header() })).text()).toContain('招待されたリンクから');
  });

  it('変更：名前（重複は 409・不正は 400）・期限（null でアンケートの期限に従う）。回答・画面に、新しい名前', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a, b] = await addInvites(h, ['山田', '佐藤']);
    const jar = await enter(h, a?.url ?? '');
    await putState(h, jar);
    const patch = (id: string | undefined, body: unknown) =>
      h.admin(`/api/admin/surveys/ops/invites/${id}`, { method: 'PATCH', json: body });
    expect(await json(await patch(a?.id, { name: '山田 花子' }))).toEqual({ ok: true });
    expect((await patch(a?.id, { name: '佐藤' })).status).toBe(409);
    expect((await patch(a?.id, { name: '  ' })).status).toBe(400);
    expect((await patch(a?.id, {})).status).toBe(400);
    expect((await patch(a?.id, { expiresAt: 'x' })).status).toBe(400);
    expect((await patch(b?.id, { name: '佐藤' })).status).toBe(200); // 自分の名前と同じは、衝突ではない
    const rows = (await json(await h.admin('/api/admin/surveys/ops/responses'))).responses as { name: string }[];
    expect(rows[0]?.name).toBe('山田 花子');
    const state = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
    expect(state.state).toMatchObject({ respondent: '山田 花子' });
    expect(jsonScript(await (await h.call('/s/ops', { cookie: jar.header() })).text(), 'oshiete-live')).toMatchObject({
      respondent: { kind: 'invite', name: '山田 花子' },
    });

    await patch(a?.id, { expiresAt: '2026-12-06T00:00:30Z' });
    h.advance(60_000);
    expect((await putState(h, jar)).status).toBe(409);
    await patch(a?.id, { expiresAt: null });
    expect((await putState(h, jar)).status).toBe(200);
  });

  it('削除：招待者と回答が消える。URL は 404。クッキーは効かない', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a, b] = await addInvites(h, ['山田', '佐藤']);
    const jar = await enter(h, a?.url ?? '');
    const jarB = await enter(h, b?.url ?? '');
    await putState(h, jar);
    await putState(h, jarB);
    expect((await h.admin(`/api/admin/surveys/ops/invites/${a?.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await h.call(pathOf(a?.url ?? ''))).status).toBe(404);
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(401);
    const rows = (await json(await h.admin('/api/admin/surveys/ops/responses'))).responses as { name: string }[];
    expect(rows.map((r) => r.name)).toEqual(['佐藤']);
    expect((await h.admin(`/api/admin/surveys/ops/invites/${a?.id}`, { method: 'DELETE' })).status).toBe(404);
    // アンケートの削除で、招待者も消える
    expect((await h.admin('/api/admin/surveys/ops?confirm=ops', { method: 'DELETE' })).status).toBe(200);
    expect(await h.repo.listInvites('ops' as never)).toEqual([]);
    expect((await h.call(pathOf(b?.url ?? ''), { ip: 'x' })).status).toBe(404);
  });
});

describe('クッキーの検査', () => {
  it('改ざん・別のアンケート・別の招待者・パスワードのクッキーの流用は、通らない', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    await publishInvite(h, {}, 'other');
    const [a] = await addInvites(h, ['山田']);
    await addInvites(h, ['山田'], {}, 'other');
    const jar = await enter(h, a?.url ?? '');
    const good = jar.get(INVITE_COOKIE) ?? '';
    const state = (cookie: string, id = 'ops') => h.call(`/api/s/${id}/state`, { cookie });
    expect((await state(`${INVITE_COOKIE}=${good}`)).status).toBe(200);

    const [payload = '', mac = ''] = good.split('.');
    const forged = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    forged.iid = `inv_${'f'.repeat(32)}`;
    expect(
      (await state(`${INVITE_COOKIE}=${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${mac}`)).status,
    ).toBe(401);
    expect((await state(`${INVITE_COOKIE}=${payload}.${mac.slice(0, -2)}AA`)).status).toBe(401);
    expect((await state(`${INVITE_COOKIE}=garbage`)).status).toBe(401);
    // ほかのアンケートに、持ち込む
    expect((await state(`oshiete_i_other=${good}`, 'other')).status).toBe(401);
    // パスワードのクッキー（形が違う）は、招待のクッキーにならない
    const pw = inviteHarness();
    await publish(pw, { ...survey(), id: 'ops' }, { share: 'distribute', password: 'pw' });
    const unlock = await pw.call('/s/ops/unlock', { json: { password: 'pw' } });
    const pwCookie = new Jar().take(unlock).get('oshiete_s_ops') ?? '';
    expect((await state(`${INVITE_COOKIE}=${pwCookie}`)).status).toBe(401);
    // 30 日を過ぎたクッキー
    h.advance(31 * 24 * 3600 * 1000);
    expect((await state(`${INVITE_COOKIE}=${good}`)).status).toBe(401);
  });

  it('招待のクッキーでは、パスワードのアンケートの API に入れない（逆も）', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    await publish(h, { ...survey(), id: 'plain' }, { share: 'distribute', password: 'pw' });
    const [a] = await addInvites(h, ['山田']);
    const jar = await enter(h, a?.url ?? '');
    expect((await h.call('/api/s/plain/state', { cookie: `oshiete_s_plain=${jar.get(INVITE_COOKIE)}` })).status).toBe(
      401,
    );
  });
});

/** 招待者の期限 × アンケートの期限 × 公開の状態：回答者に見える結果の表 */
describe('期限・公開の状態の組み合わせ', () => {
  type When = 'none' | 'past' | 'future';
  const at = (w: When): string | null =>
    w === 'none' ? null : w === 'past' ? '2026-12-05T00:00:00.000Z' : '2026-12-07T00:00:00.000Z';
  const earlier = (a: string | null, b: string | null): string | null =>
    a === null ? b : b === null ? a : Date.parse(a) < Date.parse(b) ? a : b;

  const statuses = ['open', 'closed', 'hidden'] as const;
  const whens: When[] = ['none', 'past', 'future'];
  const rows = statuses.flatMap((status) =>
    whens.flatMap((survey_) => whens.map((invite) => ({ status, survey: survey_, invite }))),
  );

  it.each(rows)(
    '状態 $status・アンケートの期限 $survey・招待者の期限 $invite',
    async ({ status, survey: surveyWhen, invite: inviteWhen }) => {
      const h = inviteHarness();
      // 期限が過去のアンケートは、作ったあとに、時計で過ぎさせる（公開は、過去の期限でも受ける）
      await publishInvite(h, surveyWhen === 'none' ? {} : { deadline: at(surveyWhen) });
      const [a] = await addInvites(h, ['山田']);
      const jar = await enter(h, a?.url ?? ''); // 先に入っておく（クッキー・回答）
      if (inviteWhen !== 'none') {
        await h.admin(`/api/admin/surveys/ops/invites/${a?.id}`, {
          method: 'PATCH',
          json: { expiresAt: at(inviteWhen) },
        });
      }
      if (status === 'closed') await h.admin('/api/admin/surveys/ops/close', { json: { message: '終了です' } });
      if (status === 'hidden') await h.admin('/api/admin/surveys/ops/hide', { json: {} });

      if (status === 'hidden') {
        // 閲覧禁止：画面・API・URL が、すべて、存在しないものと同じ 404（本文も同じ）
        const token = tokenOf(a?.url ?? '');
        for (const [path, missing, init] of [
          ['/s/ops', '/s/missing', { cookie: jar.header() }],
          ['/api/s/ops/state', '/api/s/missing/state', { cookie: jar.header() }],
          [`/s/ops/i/${token}`, `/s/missing/i/${token}`, { ip: 'fresh' }],
        ] as const) {
          const res = await h.call(path, init);
          const none = await h.call(missing, init);
          expect(res.status, path).toBe(404);
          expect(await res.text(), path).toBe(await none.text());
        }
        return;
      }

      const survey_ = at(surveyWhen);
      const mine = earlier(survey_, at(inviteWhen));
      const passed = mine !== null && Date.parse(mine) <= Date.parse(h.now());
      const closed = status === 'closed' || passed;
      const state = await json(await h.call('/api/s/ops/state', { cookie: jar.header() }));
      expect(state.meta, JSON.stringify({ status, surveyWhen, inviteWhen })).toMatchObject({
        closed,
        deadline: mine,
        expired: status === 'open' && passed,
        closeMessage: status === 'closed' ? '終了です' : '',
      });
      const put = await putState(h, jar);
      const sub = await submit(h, jar);
      expect(put.status).toBe(closed ? 409 : 200);
      expect(sub.status).toBe(closed ? 409 : 200);
      if (closed) expect(await json(put)).toMatchObject({ kind: 'closed' });

      // 画面（boot）の期限は、実効の期限。参照のみでも、画面は出る
      const page = await h.call('/s/ops', { cookie: jar.header() });
      expect(page.status).toBe(200);
      expect(jsonScript(await page.text(), 'oshiete-live')).toMatchObject({
        deadline: mine,
        respondent: { kind: 'invite', name: '山田' },
      });
      // 参照のみでも、URL を開き直せる（自分の回答を見返す）
      expect((await h.call(pathOf(a?.url ?? ''), { ip: 'again' })).status).toBe(303);
    },
  );

  it('参照のみ（期限切れ）のあと、期限を延ばすと、同じ URL・クッキーで、また書ける', async () => {
    const h = inviteHarness();
    await publishInvite(h);
    const [a] = await addInvites(h, ['山田'], { expiresAt: '2026-12-06T00:10:00Z' });
    const jar = await enter(h, a?.url ?? '');
    expect((await putState(h, jar)).status).toBe(200);
    h.advance(11 * 60 * 1000);
    expect((await putState(h, jar)).status).toBe(409);
    await h.admin(`/api/admin/surveys/ops/invites/${a?.id}`, {
      method: 'PATCH',
      json: { expiresAt: '2026-12-31T00:00:00Z' },
    });
    expect((await putState(h, jar)).status).toBe(200);
  });
});

describe('秘密を、応答・ログに出さない', () => {
  it('token・クッキーの値は、追加／再発行の応答と Set-Cookie の他に、どこにも出ない', async () => {
    const logs = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'info'),
    ];
    for (const l of logs) l.mockImplementation(() => undefined);
    try {
      const h = inviteHarness();
      await publishInvite(h);
      const [a, b] = await addInvites(h, ['山田', '佐藤']);
      const tokens = [tokenOf(a?.url ?? ''), tokenOf(b?.url ?? '')];
      const seen: string[] = [];
      const collect = async (res: Response): Promise<void> => {
        seen.push(await res.clone().text());
        res.headers.forEach((v, k) => {
          if (k !== 'set-cookie') seen.push(`${k}: ${v}`);
        });
      };
      const jar = await enter(h, a?.url ?? '');
      const cookieValues = [jar.get(INVITE_COOKIE) ?? ''];
      for (const [path, init] of [
        ['/s/ops', { cookie: jar.header() }],
        ['/s/ops', {}],
        ['/api/s/ops/state', { cookie: jar.header() }],
        ['/api/admin/surveys/ops/invites', {}],
        ['/api/admin/surveys/ops', {}],
        ['/api/admin/surveys/ops/responses', {}],
        ['/api/admin/surveys/ops/aggregate', {}],
        ['/api/admin/surveys/ops/table.csv', {}],
        [`/s/ops/i/${'C'.repeat(43)}`, {}],
        [pathOf(b?.url ?? '').replace(tokens[1] ?? '', `${tokens[1]?.slice(0, 40)}xyz`), {}],
      ] as const) {
        const res = path.startsWith('/api/admin') ? await h.admin(path, init) : await h.call(path, init);
        await collect(res);
      }
      await collect(await putState(h, jar));
      await collect(await h.admin(`/api/admin/surveys/ops/invites/${a?.id}/revoke`, { method: 'POST', json: {} }));
      await collect(await h.call(pathOf(a?.url ?? '')));
      await collect(await h.call('/api/s/ops/state', { cookie: jar.header() }));
      for (const text of seen) for (const secret of [...tokens, ...cookieValues]) expect(text).not.toContain(secret);
      for (const l of logs) expect(l).not.toHaveBeenCalled();
    } finally {
      for (const l of logs) l.mockRestore();
    }
  });

  it('保存先の破損で 500 になっても、token・クッキーを、応答にもログにも出さない', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const h = inviteHarness();
      await publishInvite(h);
      const [a] = await addInvites(h, ['山田']);
      const jar = await enter(h, a?.url ?? '');
      const original = h.repo.getInvite.bind(h.repo);
      h.repo.getInvite = async () => {
        throw new Error('保存先が壊れています');
      };
      const res = await h.call('/api/s/ops/state', { cookie: jar.header() });
      expect(res.status).toBe(500);
      const logged = JSON.stringify(error.mock.calls.map((c) => String(c[1] ?? c[0])));
      for (const s of [tokenOf(a?.url ?? ''), jar.get(INVITE_COOKIE) ?? '?']) {
        expect(await res.clone().text()).not.toContain(s);
        expect(logged).not.toContain(s);
      }
      h.repo.getInvite = original;
    } finally {
      error.mockRestore();
    }
  });
});

describe('既存の動き', () => {
  it('password のアンケートは、これまでどおり（匿名・クッキー oshiete_s_・unlock）', async () => {
    const h = inviteHarness();
    const { password } = await publish(h, survey(), { share: 'distribute' });
    const unlock = await h.call('/s/ops/unlock', { json: { password } });
    expect(unlock.status).toBe(200);
    const jar = new Jar().take(unlock);
    expect(jar.get('oshiete_s_ops')).toBeTruthy();
    expect(jar.get(INVITE_COOKIE)).toBeUndefined();
    expect((await putState(h, jar)).status).toBe(200);
    const rows = (await json(await h.admin('/api/admin/surveys/ops/responses'))).responses as {
      rid: string;
      name?: string;
    }[];
    expect(rows[0]?.rid).toMatch(/^[0-9a-f]{8}$/);
    expect(rows[0]?.name).toBeUndefined();
    // 招待の URL は、パスワードのアンケートでは、存在しない
    expect((await h.call(`/s/ops/i/${'D'.repeat(43)}`)).status).toBe(404);
    expect(ORIGIN).toBeTruthy();
  });
});

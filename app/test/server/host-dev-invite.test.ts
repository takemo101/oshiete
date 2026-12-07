// 招待モードを、手元の `host dev`（Node の本物の HTTP・ファイルの保存先）で。メモリ・D1 と、同じ振る舞い。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHostDev } from '../../src/server/host-dev';
import { demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { jsonScript, makePublicDir } from '../support/public-dir';
import { rmTmp, tmpDir } from '../support/tmp';

const AUTH = `Basic ${Buffer.from('admin:dev-pass').toString('base64')}`;
const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  for (const d of dirs.splice(0)) rmTmp(d);
});

function workspace(): { dir: string; publicDir: string } {
  const root = tmpDir('oshiete-host-invite-');
  dirs.push(root);
  const publicDir = makePublicDir(path.join(root, 'public'));
  for (const f of ['admin.html', 'admin.js', 'admin.css']) fs.writeFileSync(path.join(publicDir, f), '/* x */');
  return { dir: path.join(root, 'data'), publicDir };
}

async function start(w: { dir: string; publicDir: string }) {
  const server = await startHostDev({ port: 0, dir: w.dir, admins: 'admin:dev-pass', publicDir: w.publicDir });
  closers.push(server.close);
  return server;
}

const call = (
  base: string,
  p: string,
  init: Omit<RequestInit, 'body' | 'headers'> & {
    cookie?: string;
    admin?: boolean;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) => {
  const { cookie, admin, body, headers, ...rest } = init;
  return fetch(base + p, {
    redirect: 'manual',
    ...rest,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'oshiete',
      ...(admin ? { authorization: AUTH } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
  });
};
const cookieOf = (res: Response): string => (res.headers.getSetCookie()[0] ?? '').split(';')[0] ?? '';

describe('host dev：招待モード', () => {
  it('公開 → 招待者を追加 → URL を開く（303・token が消える）→ 回答・提出・再提出 → 名前が管理画面・CSV に', async () => {
    const server = await start(workspace());
    const survey = { ...demoSurvey(), id: 'ops' };
    const pub = await call(server.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: { survey, share: 'distribute', access: 'invite' },
    });
    expect(pub.status).toBe(200);
    expect(await pub.json()).toMatchObject({ access: 'invite', url: `${server.url}/s/ops` });

    const add = await call(server.url, '/api/admin/surveys/ops/invites', {
      method: 'POST',
      admin: true,
      body: { names: ['山田 太郎', '佐藤'] },
    });
    expect(add.status).toBe(201);
    const [a, b] = ((await add.json()) as { invites: { id: string; name: string; url: string }[] }).invites;
    expect(a?.url).toMatch(new RegExp(`^${server.url}/s/ops/i/[A-Za-z0-9_-]{43}$`));
    const token = (a?.url ?? '').split('/i/')[1] ?? '';

    // リンクなし：案内だけ
    expect(await (await call(server.url, '/s/ops')).text()).toContain('招待されたリンクから開いてください');
    // URL：303・クッキー（http なので Secure なし）・token は、Location に残らない
    const open = await call(server.url, new URL(a?.url ?? '').pathname);
    expect(open.status).toBe(303);
    expect(open.headers.get('location')).toBe('/s/ops');
    expect(open.headers.get('set-cookie') ?? '').not.toMatch(/Secure/i);
    expect(open.headers.get('referrer-policy')).toBe('no-referrer');
    const cookie = cookieOf(open);
    expect(cookie).toMatch(/^oshiete_i_ops=/);

    const page = await (await call(server.url, '/s/ops', { cookie })).text();
    expect(jsonScript(page, 'oshiete-live')).toMatchObject({ respondent: { kind: 'invite', name: '山田 太郎' } });
    expect(page).not.toContain(token);
    expect(page).not.toContain('SECRET-');

    expect(
      (await call(server.url, '/api/s/ops/state', { method: 'PUT', cookie, body: stateBody(someAnswers()) })).status,
    ).toBe(200);
    expect(
      (
        await call(server.url, '/api/s/ops/submit', {
          method: 'POST',
          cookie,
          body: stateBody(someAnswers(), { finished: true }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(server.url, '/api/s/ops/submit', {
          method: 'POST',
          cookie,
          body: stateBody(someAnswers({ tool: { value: 'paper' } }), { finished: true }),
        })
      ).status,
    ).toBe(200);

    const responses = (await (await call(server.url, '/api/admin/surveys/ops/responses', { admin: true })).json()) as {
      responses: { rid: string; name: string; status: string }[];
    };
    expect(responses.responses.map((r) => [r.rid, r.name, r.status])).toEqual([[a?.id, '山田 太郎', 'submitted']]);
    const csv = await (await call(server.url, '/api/admin/surveys/ops/table.csv', { admin: true })).text();
    expect(csv).toContain(`${a?.id},山田 太郎,submitted,`);
    const list = (await (await call(server.url, '/api/admin/surveys/ops/invites', { admin: true })).json()) as {
      invites: { name: string; status: string }[];
    };
    expect(list.invites.map((i) => [i.name, i.status])).toEqual([
      ['山田 太郎', 'submitted'],
      ['佐藤', 'unopened'],
    ]);
    expect(JSON.stringify(list)).not.toContain(token);
    expect(b?.name).toBe('佐藤');
  });

  it('再発行で旧 URL は 404・取り消しは 403・失敗は、実際のソケットの IP ごとに数えて 429', async () => {
    const server = await start(workspace());
    const survey = { ...demoSurvey(), id: 'ops' };
    await call(server.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: { survey, share: 'distribute', access: 'invite' },
    });
    const add = await call(server.url, '/api/admin/surveys/ops/invites', {
      method: 'POST',
      admin: true,
      body: { names: ['山田'] },
    });
    const [a] = ((await add.json()) as { invites: { id: string; url: string }[] }).invites;
    const path = (url: string | undefined) => new URL(url ?? '').pathname;

    const re = await call(server.url, `/api/admin/surveys/ops/invites/${a?.id}/reissue`, {
      method: 'POST',
      admin: true,
      body: {},
    });
    const fresh = ((await re.json()) as { url: string }).url;
    expect((await call(server.url, path(a?.url))).status).toBe(404);
    expect((await call(server.url, path(fresh))).status).toBe(303);
    await call(server.url, `/api/admin/surveys/ops/invites/${a?.id}/revoke`, { method: 'POST', admin: true, body: {} });
    expect((await call(server.url, path(fresh))).status).toBe(403);

    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call(server.url, `/s/ops/i/${'Z'.repeat(43)}`)).status);
    // 旧 URL の 404 が、すでに 1 回（IP ごとに 5 回まで）
    expect(codes).toEqual([404, 404, 404, 404, 429, 429]);
  });

  it('再起動しても、招待者・回答・クッキー・保存先に token の平文がない（token はハッシュだけ）', async () => {
    const w = workspace();
    const first = await start(w);
    const survey = { ...demoSurvey(), id: 'ops' };
    await call(first.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: { survey, share: 'distribute', access: 'invite' },
    });
    const add = await call(first.url, '/api/admin/surveys/ops/invites', {
      method: 'POST',
      admin: true,
      body: { names: ['山田'] },
    });
    const [a] = ((await add.json()) as { invites: { url: string }[] }).invites;
    const token = (a?.url ?? '').split('/i/')[1] ?? '';
    const cookie = cookieOf(await call(first.url, new URL(a?.url ?? '').pathname));
    await call(first.url, '/api/s/ops/state', { method: 'PUT', cookie, body: stateBody(someAnswers()) });
    await first.close();

    const second = await start(w);
    const state = (await (await call(second.url, '/api/s/ops/state', { cookie })).json()) as {
      state: { answers: Record<string, unknown> } | null;
    };
    expect(Object.keys(state.state?.answers ?? {})).toContain('tool');
    expect((await call(second.url, new URL(a?.url ?? '').pathname)).status).toBe(303);

    const all = [path.join(w.dir, 'invites', 'ops.json'), path.join(w.dir, 'surveys', 'ops.json')];
    for (const f of all) expect(fs.readFileSync(f, 'utf8')).not.toContain(token);
    expect(fs.statSync(all[0] ?? '').mode & 0o777).toBe(0o600);
  });
});

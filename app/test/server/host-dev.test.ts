// `startHostDev`：同じアプリを、Node の本物の HTTP サーバー（127.0.0.1）で動かす。本物の fetch で、公開 → 回答 → 集計。再起動しても、保存・クッキーが続く。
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
  const root = tmpDir('oshiete-host-dev-');
  dirs.push(root);
  const publicDir = makePublicDir(path.join(root, 'public'));
  fs.writeFileSync(path.join(publicDir, 'admin.html'), '<!doctype html><title>admin</title>');
  fs.writeFileSync(path.join(publicDir, 'admin.js'), '/* admin */');
  fs.writeFileSync(path.join(publicDir, 'admin.css'), 'body{}');
  return { dir: path.join(root, 'data'), publicDir };
}

async function start(w: { dir: string; publicDir: string }, port = 0) {
  const server = await startHostDev({ port, dir: w.dir, admins: 'admin:dev-pass', publicDir: w.publicDir });
  closers.push(server.close);
  return server;
}

const api = (
  base: string,
  p: string,
  init: RequestInit & { cookie?: string; admin?: boolean } = {},
): Promise<Response> => {
  const { cookie, admin, headers, ...rest } = init;
  return fetch(base + p, {
    ...rest,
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

describe('startHostDev（実際の HTTP）', () => {
  it('127.0.0.1 で待ち受け、管理者・回答者の経路が、実際に動く', async () => {
    const server = await start(workspace());
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect((await fetch(`${server.url}/`)).status).toBe(200);
    expect((await fetch(`${server.url}/admin`)).status).toBe(401);
    expect((await fetch(`${server.url}/admin`, { headers: { authorization: AUTH } })).status).toBe(200);

    const survey = { ...demoSurvey(), id: 'ops' };
    const pub = await api(server.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: JSON.stringify({ survey, share: 'distribute' }),
    });
    expect(pub.status).toBe(200);
    const published = (await pub.json()) as { url: string; password: string };
    expect(published.url).toBe(`${server.url}/s/ops`);

    // 入力画面 → 間違い → 正しいパスワード
    expect(await (await fetch(`${server.url}/s/ops`)).text()).toContain('type="password"');
    expect(
      (await api(server.url, '/s/ops/unlock', { method: 'POST', body: JSON.stringify({ password: 'wrong' }) })).status,
    ).toBe(401);
    const unlock = await api(server.url, '/s/ops/unlock', {
      method: 'POST',
      body: JSON.stringify({ password: published.password }),
    });
    expect(unlock.status).toBe(200);
    const cookie = cookieOf(unlock);
    expect(cookie).toMatch(/^oshiete_s_ops=/);

    const page = await (await fetch(`${server.url}/s/ops`, { headers: { cookie } })).text();
    expect(jsonScript(page, 'oshiete-live')).toMatchObject({ mode: 'host', api: '/api/s/ops' });
    expect(page).not.toContain('SECRET-');

    const put = await api(server.url, '/api/s/ops/state', {
      method: 'PUT',
      cookie,
      body: JSON.stringify(stateBody(someAnswers())),
    });
    expect(put.status).toBe(200);
    const submit = await api(server.url, '/api/s/ops/submit', {
      method: 'POST',
      cookie,
      body: JSON.stringify(stateBody(someAnswers(), { finished: true })),
    });
    expect(submit.status).toBe(200);

    const agg = (await (await api(server.url, '/api/admin/surveys/ops/aggregate', { admin: true })).json()) as {
      respondents: { submitted: number };
    };
    expect(agg.respondents.submitted).toBe(1);
    const csv = await (await api(server.url, '/api/admin/surveys/ops/table.csv', { admin: true })).text();
    expect(csv).toContain('引き継ぎが大変です');

    // 書き込みに、独自のヘッダーがなければ、403
    const noHeader = await fetch(`${server.url}/api/s/ops/state`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(noHeader.status).toBe(403);
  });

  it('総当たり対策は、接続元ごと。実際のソケットのアドレスで数える', async () => {
    const server = await start(workspace());
    const survey = { ...demoSurvey(), id: 'ops' };
    await api(server.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: JSON.stringify({ survey, share: 'distribute', password: 'right' }),
    });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++)
      statuses.push(
        (await api(server.url, '/s/ops/unlock', { method: 'POST', body: JSON.stringify({ password: 'bad' }) })).status,
      );
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('再起動しても、アンケート・回答・クッキーが続く（鍵は保存先に、0600 で）', async () => {
    const w = workspace();
    const first = await start(w);
    const survey = { ...demoSurvey(), id: 'ops' };
    await api(first.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: JSON.stringify({ survey, share: 'distribute', password: 'pw' }),
    });
    const cookie = cookieOf(
      await api(first.url, '/s/ops/unlock', { method: 'POST', body: JSON.stringify({ password: 'pw' }) }),
    );
    await api(first.url, '/api/s/ops/state', { method: 'PUT', cookie, body: JSON.stringify(stateBody(someAnswers())) });
    await first.close();

    const second = await start(w);
    const state = (await (await api(second.url, '/api/s/ops/state', { cookie })).json()) as {
      state: { answers: Record<string, unknown> } | null;
    };
    expect(Object.keys(state.state?.answers ?? {})).toContain('tool');
    expect(fs.statSync(path.join(w.dir, 'session-secret')).mode & 0o777).toBe(0o600);
  });

  it('保存先のファイルに、パスワードそのものは入らない', async () => {
    const w = workspace();
    const server = await start(w);
    const survey = { ...demoSurvey(), id: 'ops' };
    await api(server.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: JSON.stringify({ survey, share: 'distribute', password: 'unique-plain-password' }),
    });
    const text = fs.readFileSync(path.join(w.dir, 'surveys', 'ops.json'), 'utf8');
    expect(text).not.toContain('unique-plain-password');
    expect(text).toContain('pbkdf2$100000$');
  });
});

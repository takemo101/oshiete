// `startHostDev`：同じアプリを、Node の本物の HTTP サーバー（127.0.0.1）で動かす。本物の fetch で、公開 → 回答 → 集計。再起動しても、保存・クッキーが続く。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHostDev } from '../../src/server/host-dev';
import { AUD, newTestKey, personClaims, signJwt, TEAM, tokenClaims } from '../support/access-jwt';
import { demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { jsonScript, makePublicDir } from '../support/public-dir';
import { SseReader } from '../support/sse';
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
  it('書き出し：定義（intent つき）と単体 HTML（顧客向け・mermaid は public/ から）が、実際の HTTP で、ダウンロードとして返る', async () => {
    const w = workspace();
    const server = await start(w);
    const survey = { ...demoSurvey({ description: '```mermaid\ngraph TD; A-->B\n```' }), id: 'ops' };
    const body = JSON.stringify({ survey, share: 'distribute' });
    expect((await api(server.url, '/api/admin/surveys/ops', { method: 'PUT', admin: true, body })).status).toBe(200);

    expect((await fetch(`${server.url}/api/admin/surveys/ops/definition`)).status).toBe(401);
    const def = await fetch(`${server.url}/api/admin/surveys/ops/definition`, { headers: { authorization: AUTH } });
    expect(def.status).toBe(200);
    expect(def.headers.get('content-disposition')).toBe('attachment; filename="ops.survey.json"');
    expect(await def.json()).toEqual(survey);

    const res = await fetch(`${server.url}/api/admin/surveys/ops/html`, { headers: { authorization: AUTH } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="ops.html"');
    const html = await res.text();
    expect(html).not.toContain('SECRET-');
    expect(jsonScript(html, 'oshiete-live')).toBeNull();
    expect(html).toContain('__mermaid'); // public/mermaid.min.js から
  });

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

  it('共同回答：2 人が実際の HTTP で同じ回答を編集し、3 人目が SSE で変更を受け取る。管理画面には rid:"room" の 1 件', async () => {
    const server = await start(workspace());
    const survey = { ...demoSurvey(), id: 'ops' };
    const pub = await api(server.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      admin: true,
      body: JSON.stringify({ survey, share: 'collaborate' }),
    });
    const { password } = (await pub.json()) as { password: string };
    const enter = async (): Promise<string> =>
      cookieOf(await api(server.url, '/s/ops/unlock', { method: 'POST', body: JSON.stringify({ password }) }));
    const [alice, bob, watcher] = [await enter(), await enter(), await enter()];
    const entry = (id: string, type: string, extra: Record<string, unknown>) => ({
      id,
      type,
      question: id,
      status: 'answered',
      ...extra,
    });
    const send = (cookie: string, name: string, ops: unknown[]) =>
      api(server.url, '/api/s/ops/room/ops', { method: 'POST', cookie, body: JSON.stringify({ name, ops }) });

    const events = await api(server.url, '/api/s/ops/room/events', { cookie: watcher });
    expect(events.headers.get('content-type')).toContain('text/event-stream');
    const sse = new SseReader(events);
    expect((await sse.expect('snapshot')).data).toMatchObject({ rev: 0, answers: {} });

    // 2 人が、同時に、別々の質問を編集する
    const [a, b] = await Promise.all([
      send(alice, 'アリス', [{ qid: 'tool', entry: entry('tool', 'single', { value: 'excel' }) }]),
      send(bob, 'ボブ', [{ qid: 'memo', entry: entry('memo', 'text', { value: '共同で書いた' }) }]),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const first = await sse.expect('change');
    const second = await sse.expect('change');
    expect([first.data.rev, second.data.rev]).toEqual([1, 2]);
    expect(
      [...(first.data.changes as { by: string }[]), ...(second.data.changes as { by: string }[])]
        .map((c) => c.by)
        .sort(),
    ).toEqual(['アリス', 'ボブ']);

    // 後勝ち：アリスの tool を、ボブが上書きする
    await send(bob, 'ボブ', [{ qid: 'tool', entry: entry('tool', 'single', { value: 'paper' }) }]);
    expect((await sse.expect('change')).data).toMatchObject({ rev: 3, changes: [{ qid: 'tool', by: 'ボブ' }] });
    const view = (await (await api(server.url, '/api/s/ops/room', { cookie: watcher })).json()) as {
      room: { rev: number; answers: Record<string, { entry: { value: unknown } }> };
    };
    expect(view.room.rev).toBe(3);
    expect(view.room.answers.tool?.entry.value).toBe('paper');

    const responses = (await (await api(server.url, '/api/admin/surveys/ops/responses', { admin: true })).json()) as {
      responses: { rid: string; contributors: string[] }[];
    };
    expect(responses.responses.map((r) => r.rid)).toEqual(['room']);
    expect(responses.responses[0]?.contributors).toEqual(['ボブ', 'アリス']);
    expect(await (await api(server.url, '/api/admin/surveys/ops/table.csv', { admin: true })).text()).toContain(
      '共同で書いた',
    );
    // SSE をつないだまま、afterEach の close() が、止まらずに終わる
  });
});

describe('startHostDev：OSHIETE_AUTH=access（実際の HTTP・JWKS のファイル）', () => {
  it('ファイルの公開鍵で JWT を検証する。名簿・署名・Cookie・回答者の経路・設定の誤りが、実際の HTTP で動く', async () => {
    const w = workspace();
    const key = await newTestKey('dev-k1');
    const rogue = await newTestKey('dev-k1');
    const jwksFile = path.join(w.dir, '..', 'jwks.json');
    fs.writeFileSync(jwksFile, JSON.stringify({ keys: [key.publicJwk] }));
    // 時計は、本物（Date.now）。JWT の日時も、いまを基準にする
    const nowSeconds = Math.floor(Date.now() / 1000);
    const server = await startHostDev({
      port: 0,
      dir: w.dir,
      admins: 'alice@example.com\ntoken:cli.access',
      publicDir: w.publicDir,
      auth: 'access',
      accessTeam: TEAM,
      accessAud: AUD,
      accessJwksFile: jwksFile,
    });
    closers.push(server.close);

    const alice = await signJwt(key, personClaims('alice@example.com', {}, nowSeconds));
    const get = (p: string, init: RequestInit = {}) => fetch(server.url + p, init);

    // JWT なし・偽造・名簿にいない人・Basic
    expect((await get('/admin')).status).toBe(401);
    expect((await get('/api/admin/surveys', { headers: { authorization: AUTH } })).status).toBe(401);
    const forged = await signJwt(rogue, personClaims('alice@example.com', {}, nowSeconds));
    expect((await get('/api/admin/surveys', { headers: { 'cf-access-jwt-assertion': forged } })).status).toBe(401);
    const mallory = await signJwt(key, personClaims('mallory@example.com', {}, nowSeconds));
    expect((await get('/api/admin/surveys', { headers: { 'cf-access-jwt-assertion': mallory } })).status).toBe(403);

    // 正しい JWT：ヘッダー・Cookie
    expect((await get('/admin', { headers: { 'cf-access-jwt-assertion': alice } })).status).toBe(200);
    const who = await get('/api/admin/whoami', { headers: { cookie: `CF_Authorization=${alice}` } });
    expect(await who.json()).toEqual({ auth: 'access', user: 'alice@example.com' });
    const cli = await signJwt(key, tokenClaims('cli.access', {}, nowSeconds));
    expect(await (await get('/api/admin/whoami', { headers: { 'cf-access-jwt-assertion': cli } })).json()).toEqual({
      auth: 'access',
      user: 'token:cli.access',
    });

    // 公開 → 回答者は、Access なしで、パスワードだけで入る
    const survey = { ...demoSurvey(), id: 'ops' };
    const pub = await api(server.url, '/api/admin/surveys/ops', {
      method: 'PUT',
      headers: { 'cf-access-jwt-assertion': alice },
      body: JSON.stringify({ survey, share: 'distribute' }),
    });
    expect(pub.status).toBe(200);
    const { password } = (await pub.json()) as { password: string };
    expect(await (await get('/s/ops')).text()).toContain('type="password"');
    const unlock = await api(server.url, '/s/ops/unlock', { method: 'POST', body: JSON.stringify({ password }) });
    expect(unlock.status).toBe(200);

    // 鍵の入れ替え：ファイルを書き換えると、次の要求から、新しい鍵で検証する
    const next = await newTestKey('dev-k2');
    const rotated = await signJwt(next, personClaims('alice@example.com', {}, nowSeconds));
    expect((await get('/api/admin/surveys', { headers: { 'cf-access-jwt-assertion': rotated } })).status).toBe(401);
    fs.writeFileSync(jwksFile, JSON.stringify({ keys: [key.publicJwk, next.publicJwk] }));
    expect((await get('/api/admin/surveys', { headers: { 'cf-access-jwt-assertion': rotated } })).status).toBe(200);
  });

  it('設定が足りない（AUD なし）：管理者の経路は 503。壊れた JWKS のファイルも 503', async () => {
    const w = workspace();
    const key = await newTestKey('dev-k1');
    const jwt = await signJwt(key, personClaims('alice@example.com', {}, Math.floor(Date.now() / 1000)));
    const missing = await startHostDev({
      port: 0,
      dir: w.dir,
      admins: 'alice@example.com',
      publicDir: w.publicDir,
      auth: 'access',
      accessTeam: TEAM,
    });
    closers.push(missing.close);
    const res = await fetch(`${missing.url}/api/admin/surveys`, { headers: { 'cf-access-jwt-assertion': jwt } });
    expect(res.status).toBe(503);
    expect((await fetch(`${missing.url}/`)).status).toBe(200);

    const broken = path.join(w.dir, '..', 'broken.json');
    fs.writeFileSync(broken, '{ not json');
    const w2 = workspace();
    const bad = await startHostDev({
      port: 0,
      dir: w2.dir,
      admins: 'alice@example.com',
      publicDir: w2.publicDir,
      auth: 'access',
      accessTeam: TEAM,
      accessAud: AUD,
      accessJwksFile: broken,
    });
    closers.push(bad.close);
    expect((await fetch(`${bad.url}/api/admin/surveys`, { headers: { 'cf-access-jwt-assertion': jwt } })).status).toBe(
      503,
    );
  });
});

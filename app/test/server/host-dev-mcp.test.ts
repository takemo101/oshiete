// `/mcp` を、手元の `host dev`（Node の本物の HTTP・ファイルの保存先）で。キーは、ファイルに、ハッシュだけで残る。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHostDev } from '../../src/server/host-dev';
import { demoSurvey } from '../support/demo-survey';
import { makePublicDir } from '../support/public-dir';
import { rmTmp, tmpDir } from '../support/tmp';

const AUTH = `Basic ${Buffer.from('admin:dev-pass').toString('base64')}`;
const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  for (const d of dirs.splice(0)) rmTmp(d);
});

/** `<root>/host/public`（雛形）と、`<root>/references`（書き方の文書）：配布した skill と同じ位置 */
function workspace(opts: { references?: boolean } = {}) {
  const root = tmpDir('oshiete-host-mcp-');
  dirs.push(root);
  const publicDir = makePublicDir(path.join(root, 'host', 'public'));
  for (const f of ['admin.html', 'admin.js', 'admin.css']) fs.writeFileSync(path.join(publicDir, f), '/* x */');
  if (opts.references !== false) {
    fs.mkdirSync(path.join(root, 'references'));
    fs.writeFileSync(path.join(root, 'references', 'schema.md'), '# 手元のスキーマ\n');
    fs.writeFileSync(path.join(root, 'references', 'design-guide.md'), '# 手元の設計\n');
  }
  return { dir: path.join(root, 'data'), publicDir, root };
}

async function start(w: { dir: string; publicDir: string }) {
  const server = await startHostDev({ port: 0, dir: w.dir, admins: 'admin:dev-pass', publicDir: w.publicDir });
  closers.push(server.close);
  return server;
}

const post = (base: string, secret: string | undefined, body: unknown, extra: Record<string, string> = {}) =>
  fetch(`${base}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(secret ? { authorization: `Bearer ${secret}` } : {}),
      ...extra,
    },
    body: JSON.stringify(body),
  });
const admin = (base: string, p: string, init: { method?: string; body?: unknown } = {}) =>
  fetch(base + p, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', 'x-requested-with': 'oshiete', authorization: AUTH },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function key(base: string, body: Record<string, unknown> = { name: 'dev' }): Promise<string> {
  return ((await (await admin(base, '/api/admin/keys', { body })).json()) as { secret: string }).secret;
}
/** テスト用：応答の JSON を、辞書のように読む（形は、expect で確かめる） */
type Dyn = ReturnType<typeof JSON.parse>;
const callTool = async (base: string, secret: string, name: string, args: unknown = {}) => {
  const res = await post(base, secret, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const body = (await res.json()) as { result: { content: { text: string }[]; isError?: boolean } };
  return { isError: body.result.isError === true, value: JSON.parse(body.result.content[0]?.text ?? 'null') as Dyn };
};

describe('host dev：/mcp', () => {
  it('キーの作成 → initialize → tools/list → tools/call（公開・読み取り・削除）。実際の HTTP で', async () => {
    const server = await start(workspace());
    const secret = await key(server.url);
    const init = await post(server.url, secret, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18' },
    });
    expect(init.status).toBe(200);
    expect(await init.json()).toMatchObject({
      result: { protocolVersion: '2025-06-18', serverInfo: { name: 'oshiete' } },
    });
    expect((await post(server.url, secret, { jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    const list = (await (await post(server.url, secret, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()) as {
      result: { tools: unknown[] };
    };
    expect(list.result.tools).toHaveLength(19);

    const survey = { ...demoSurvey(), id: 'ops' };
    const published = await callTool(server.url, secret, 'oshiete_publish_survey', { definition: survey });
    expect(published.value).toMatchObject({ ok: true, url: `${server.url}/s/ops` });
    expect(published.value.password).toMatch(/^[a-z2-7]{4}(-[a-z2-7]{4}){3}$/);
    expect((await callTool(server.url, secret, 'oshiete_list_surveys')).value.surveys).toHaveLength(1);
    expect(
      (await callTool(server.url, secret, 'oshiete_delete_survey', { id: 'ops', confirmId: 'ops' })).value.ok,
    ).toBe(true);
  });

  it('401・405・403・read のキー・削除したキー・期限切れ（時計は、実時間：期限は、すぐ先）', async () => {
    const server = await start(workspace());
    const full = await key(server.url);
    const read = await key(server.url, { name: 'ro', scope: 'read' });
    expect((await post(server.url, undefined, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(401);
    expect((await fetch(`${server.url}/mcp`)).status).toBe(405);
    expect(
      (await post(server.url, full, { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'http://evil.example' }))
        .status,
    ).toBe(403);
    expect(
      (
        await post(
          server.url,
          full,
          { jsonrpc: '2.0', id: 1, method: 'ping' },
          { 'mcp-protocol-version': '1999-01-01' },
        )
      ).status,
    ).toBe(400);
    const blocked = await callTool(server.url, read, 'oshiete_delete_survey', { id: 'x', confirmId: 'x' });
    expect(blocked).toMatchObject({ isError: true, value: { kind: 'read-only-key' } });
    // 管理 API には、キーでは入れない
    expect((await fetch(`${server.url}/api/admin/keys`, { headers: { authorization: `Bearer ${full}` } })).status).toBe(
      401,
    );

    const list = (
      (await (await admin(server.url, '/api/admin/keys')).json()) as { keys: { id: string; name: string }[] }
    ).keys;
    const id = list.find((k) => k.name === 'dev')?.id ?? '';
    expect((await admin(server.url, `/api/admin/keys/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await post(server.url, full, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(401);

    const soon = await key(server.url, { name: 'soon', expiresAt: new Date(Date.now() + 1500).toISOString() });
    expect((await post(server.url, soon, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1700));
    expect((await post(server.url, soon, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(401);
  });

  it('書き方の文書は、skill の中の位置（<publicDir>/../../references）から。なければ、文書なし', async () => {
    const withDocs = await start(workspace());
    const secret = await key(withDocs.url);
    const read = await post(withDocs.url, secret, {
      jsonrpc: '2.0',
      id: 1,
      method: 'resources/read',
      params: { uri: 'oshiete://guide/schema' },
    });
    expect(await read.json()).toMatchObject({ result: { contents: [{ text: '# 手元のスキーマ\n' }] } });
    expect((await callTool(withDocs.url, secret, 'oshiete_get_authoring_guide')).value).toEqual({
      schema: '# 手元のスキーマ\n',
      design: '# 手元の設計\n',
    });

    const bare = await start(workspace({ references: false }));
    const bareKey = await key(bare.url);
    const none = await callTool(bare.url, bareKey, 'oshiete_get_authoring_guide');
    expect(none).toMatchObject({ isError: true, value: { kind: 'guide-unavailable' } });
  });

  it('再起動しても、キーが使える。保存先には、秘密の平文がない（ハッシュだけ・0600）', async () => {
    const w = workspace();
    const first = await start(w);
    const secret = await key(first.url);
    await first.close();
    const second = await start(w);
    expect((await post(second.url, secret, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(200);
    const file = path.join(w.dir, 'api-keys.json');
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toContain(secret);
    expect(text).not.toContain(secret.slice(4));
    expect(text).toContain('key_hash');
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });
});

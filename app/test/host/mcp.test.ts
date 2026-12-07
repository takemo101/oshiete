// API キー（管理）と `/mcp`（MCP サーバー）。`app.request()` とメモリの保存先・偽の時計・偽の乱数で、API の振る舞いを確かめる。
import { describe, expect, it, vi } from 'vitest';
import { createKey, webRandom } from '../../src/shared';
import { demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { ADMIN_AUTH, enter, type Harness, Jar, json, makeHarness, ORIGIN, publish, seededRandom } from './harness';

const survey = (id = 'ops') => ({ ...demoSurvey(), id });
const SECRET_FORMAT = /^osk_[A-Za-z0-9_-]{43}$/;
const MIN = 60_000;

const mcpHarness = (opts: Parameters<typeof makeHarness>[0] = {}) => makeHarness({ random: seededRandom(11), ...opts });

/** 管理 API でキーを作る。秘密を返す */
async function newKey(
  h: Harness,
  body: Record<string, unknown> = { name: 'テスト' },
): Promise<{ id: string; secret: string }> {
  const res = await h.admin('/api/admin/keys', { json: body });
  if (res.status !== 201) throw new Error(`キーを作れません: ${res.status} ${await res.text()}`);
  const made = (await res.json()) as { key: { id: string }; secret: string };
  return { id: made.key.id, secret: made.secret };
}

/** テスト用：応答の JSON を、辞書のように読む（形は、expect で確かめる） */
type Dyn = ReturnType<typeof JSON.parse>;

interface Rpc {
  res: Response;
  body: Dyn;
}
async function rpc(
  h: Harness,
  secret: string | undefined,
  method: string,
  params?: unknown,
  id: number | null = 1,
  headers: Record<string, string> = {},
): Promise<Rpc> {
  const res = await h.call('/mcp', {
    json: { jsonrpc: '2.0', ...(id === null ? {} : { id }), method, ...(params === undefined ? {} : { params }) },
    ...(secret === undefined ? {} : { authorization: `Bearer ${secret}` }),
    headers,
  });
  const text = await res.text();
  return { res, body: text === '' ? {} : JSON.parse(text) };
}

interface Called {
  isError: boolean;
  text: string;
  value: Dyn;
}
async function call(h: Harness, secret: string, name: string, args: Record<string, unknown> = {}): Promise<Called> {
  const { body } = await rpc(h, secret, 'tools/call', { name, arguments: args });
  if (body.error !== undefined) throw new Error(`JSON-RPC の誤り: ${JSON.stringify(body.error)}`);
  const text: string = body.result.content[0].text;
  return { isError: body.result.isError === true, text, value: JSON.parse(text) };
}

async function setup(opts: Parameters<typeof makeHarness>[0] = {}) {
  const h = mcpHarness(opts);
  const full = await newKey(h, { name: 'フル' });
  return { h, key: full.secret };
}

describe('API キー（管理 API）', () => {
  it('作成：201・secret はこの応答だけ・prefix・既定は full・無期限。保存はハッシュだけ', async () => {
    const h = mcpHarness();
    const res = await h.admin('/api/admin/keys', { json: { name: '  Claude Code 用 ' } });
    expect(res.status).toBe(201);
    const made = (await res.json()) as { key: Record<string, unknown>; secret: string };
    expect(made.secret).toMatch(SECRET_FORMAT);
    expect(made.key).toEqual({
      id: expect.stringMatching(/^key_[0-9a-f]{32}$/),
      name: 'Claude Code 用',
      prefix: made.secret.slice(0, 10),
      scope: 'full',
      createdAt: h.now(),
      expiresAt: null,
    });
    expect(made.key.prefix).toMatch(/^osk_/);
    const stored = JSON.stringify(await h.repo.listApiKeys());
    expect(stored).not.toContain(made.secret);
    expect(stored).not.toContain(made.secret.slice(4));
    expect(stored).toMatch(/"keyHash":"[0-9a-f]{64}"/);

    const list = await h.admin('/api/admin/keys');
    const text = await list.text();
    expect(text).not.toContain(made.secret);
    expect(text).not.toContain('keyHash');
    expect(JSON.parse(text)).toEqual({
      keys: [{ ...made.key, lastUsedAt: null, status: 'active' }],
    });
  });

  it('権限・期限：read・期限つき（未来の時刻のみ）。期限が過ぎると expired と表示される', async () => {
    const h = mcpHarness();
    const { id } = await newKey(h, { name: '読み取り', scope: 'read', expiresAt: '2026-12-06T09:30:00+09:00' });
    expect(id).toMatch(/^key_/);
    h.advance(31 * MIN);
    const [only] = ((await (await h.admin('/api/admin/keys')).json()) as { keys: Record<string, unknown>[] }).keys;
    expect(only).toMatchObject({ scope: 'read', expiresAt: '2026-12-06T00:30:00.000Z', status: 'expired' });
    // 期限が、まだ先なら active
    const later = await newKey(h, { name: '先', expiresAt: '2026-12-31T00:00:00Z' });
    const keys = ((await (await h.admin('/api/admin/keys')).json()) as { keys: { id: string; status: string }[] }).keys;
    expect(keys.find((k) => k.id === later.id)?.status).toBe('active');
  });

  it('入力の誤りは 400（kind: invalid-key）：名前・権限・期限（過去・形）', async () => {
    const h = mcpHarness();
    const post = (body: unknown) => h.admin('/api/admin/keys', { json: body });
    for (const bad of [
      {},
      { name: '' },
      { name: '   ' },
      { name: 'a'.repeat(61) },
      { name: 'a\nb' },
      { name: 42 },
      { name: 'ok', scope: 'admin' },
      { name: 'ok', expiresAt: '2026-12-05T00:00:00Z' },
      { name: 'ok', expiresAt: '2026-12-06T00:00:00Z' },
      { name: 'ok', expiresAt: 'tomorrow' },
      { name: 'ok', expiresAt: 5 },
    ]) {
      const res = await post(bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(await json(res)).toMatchObject({ ok: false, kind: 'invalid-key' });
    }
    expect((await post('x')).status).toBe(400);
    expect(await h.repo.listApiKeys()).toEqual([]);
  });

  it('50 個まで（超えると 409 key-limit）。削除すれば、また作れる', async () => {
    const h = mcpHarness();
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) ids.push((await newKey(h, { name: `キー ${i}` })).id);
    const over = await h.admin('/api/admin/keys', { json: { name: 'もう 1 つ' } });
    expect(over.status).toBe(409);
    expect(await json(over)).toMatchObject({ kind: 'key-limit' });
    expect((await h.admin(`/api/admin/keys/${ids[0]}`, { method: 'DELETE' })).status).toBe(200);
    expect((await h.admin('/api/admin/keys', { json: { name: 'もう 1 つ' } })).status).toBe(201);
  });

  it('削除：即座に使えなくなる。ないものは 404 key-not-found', async () => {
    const h = mcpHarness();
    const a = await newKey(h);
    expect((await rpc(h, a.secret, 'ping')).res.status).toBe(200);
    expect(await json(await h.admin(`/api/admin/keys/${a.id}`, { method: 'DELETE' }))).toEqual({ ok: true });
    expect((await rpc(h, a.secret, 'ping')).res.status).toBe(401);
    for (const id of [a.id, `key_${'0'.repeat(32)}`, 'nope']) {
      const res = await h.admin(`/api/admin/keys/${id}`, { method: 'DELETE' });
      expect(res.status, id).toBe(404);
      expect(await json(res)).toMatchObject({ kind: 'key-not-found', message: expect.any(String) });
    }
  });

  it('管理者だけ：認証なし・回答者のクッキー・CSRF ヘッダーなしは通らない', async () => {
    const h = mcpHarness();
    expect((await h.call('/api/admin/keys')).status).toBe(401);
    expect((await h.call('/api/admin/keys', { json: { name: 'x' } })).status).toBe(401);
    expect((await h.admin('/api/admin/keys', { json: { name: 'x' }, csrf: false })).status).toBe(403);
    expect(
      (await h.admin('/api/admin/keys', { json: { name: 'x' }, headers: { origin: 'https://evil.example' } })).status,
    ).toBe(403);
    expect(await h.repo.listApiKeys()).toEqual([]);
  });
});

describe('API キーでは、管理者の経路に入れない（逆に、管理者の認証では /mcp に入れない）', () => {
  it('Bearer osk_… は、/api/admin/*・/admin・/admin.js で 401。キーの管理も、できない', async () => {
    const { h, key } = await setup();
    const auth = { authorization: `Bearer ${key}` };
    for (const [method, path] of [
      ['GET', '/api/admin/surveys'],
      ['GET', '/api/admin/keys'],
      ['POST', '/api/admin/keys'],
      ['DELETE', `/api/admin/keys/key_${'0'.repeat(32)}`],
      ['GET', '/api/admin/whoami'],
      ['GET', '/admin'],
      ['GET', '/admin.js'],
      ['PUT', '/api/admin/surveys/ops'],
    ] as const) {
      const res = await h.call(path, {
        method,
        ...auth,
        ...(method === 'GET' || method === 'DELETE' ? {} : { json: { name: 'x' } }),
      });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
    expect(await h.repo.listApiKeys()).toHaveLength(1);
  });

  it('管理者の Basic は、/mcp で 401（キーだけ）。キーの値を、Basic のパスワードに入れても、管理者にならない', async () => {
    const { h, key } = await setup();
    const res = await h.call('/mcp', { json: { jsonrpc: '2.0', id: 1, method: 'ping' }, authorization: ADMIN_AUTH });
    expect(res.status).toBe(401);
    const asBasic = `Basic ${Buffer.from(`admin:${key}`).toString('base64')}`;
    expect((await h.call('/api/admin/keys', { authorization: asBasic })).status).toBe(401);
    expect(
      (await h.call('/mcp', { json: { jsonrpc: '2.0', id: 1, method: 'ping' }, authorization: asBasic })).status,
    ).toBe(401);
  });

  it('Access モード（管理者の認証が別）でも、/mcp は、Worker のキーで入れる', async () => {
    const h = mcpHarness({ adminAuth: { mode: 'misconfigured', reason: '管理者の認証を使わない試験' } });
    const created = await createKey({ repo: h.repo, clock: { now: h.now }, random: webRandom }, { name: 'a' });
    if (!created.ok) throw new Error('キーを作れません');
    expect((await h.call('/api/admin/keys', { authorization: `Bearer ${created.value.secret}` })).status).toBe(503);
    expect((await rpc(h, created.value.secret, 'ping')).res.status).toBe(200);
  });
});

describe('/mcp：認証・メソッド・Origin・回数', () => {
  it('POST 以外は 405（Allow: POST）。認証なしでも 405', async () => {
    const h = mcpHarness();
    for (const method of ['GET', 'DELETE', 'OPTIONS', 'PUT', 'PATCH']) {
      const res = await h.call('/mcp', { method });
      expect(res.status, method).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('401（WWW-Authenticate: Bearer）：ない・形が違う・知らない・期限切れ・削除済み。理由を区別しない', async () => {
    const h = mcpHarness();
    const expiring = await newKey(h, { name: '期限', expiresAt: '2026-12-06T00:10:00Z' });
    const deleted = await newKey(h, { name: '削除' });
    await h.admin(`/api/admin/keys/${deleted.id}`, { method: 'DELETE' });
    h.advance(11 * MIN);
    const bodies = new Set<string>();
    for (const [i, authorization] of [
      undefined,
      'Bearer',
      'Bearer ',
      'Bearer nope',
      `Bearer osk_${'A'.repeat(43)}`,
      `Bearer ${expiring.secret}`,
      `Bearer ${deleted.secret}`,
      `Bearer ${expiring.secret.slice(0, -1)}`,
      `Basic ${expiring.secret}`,
      expiring.secret,
    ].entries()) {
      const res = await h.call('/mcp', {
        json: { jsonrpc: '2.0', id: 1, method: 'ping' },
        authorization,
        ip: `ip-${i}`,
      });
      expect(res.status, String(authorization)).toBe(401);
      expect(res.headers.get('www-authenticate')).toBe('Bearer');
      bodies.add(await res.text());
    }
    expect(bodies.size).toBe(1);
  });

  it('Origin が他サイトなら 403。同じオリジン・Origin なし（サーバー間）は通る。CORS ヘッダーは付けない', async () => {
    const { h, key } = await setup();
    const ping = (origin?: string) =>
      h.call('/mcp', {
        json: { jsonrpc: '2.0', id: 1, method: 'ping' },
        authorization: `Bearer ${key}`,
        headers: origin === undefined ? {} : { origin },
      });
    expect((await ping('https://evil.example')).status).toBe(403);
    expect((await ping('null')).status).toBe(403);
    const same = await ping(ORIGIN);
    expect(same.status).toBe(200);
    expect(same.headers.get('access-control-allow-origin')).toBeNull();
    expect((await ping()).status).toBe(200);
  });

  it('キーごとに 1 分に 120 回まで（超えると 429・Retry-After）。窓が過ぎれば戻る。別のキーは、別', async () => {
    const { h, key } = await setup();
    const other = await newKey(h, { name: '別' });
    for (let i = 0; i < 120; i++) expect((await rpc(h, key, 'ping')).res.status, String(i)).toBe(200);
    const limited = await rpc(h, key, 'ping');
    expect(limited.res.status).toBe(429);
    expect(limited.res.headers.get('retry-after')).toBe('60');
    expect((await rpc(h, other.secret, 'ping')).res.status).toBe(200);
    h.advance(MIN + 1);
    expect((await rpc(h, key, 'ping')).res.status).toBe(200);
  });

  it('認証の失敗は、接続元ごとに数える（10 分で 20 回を超えたら 429。合っていても）', async () => {
    const { h, key } = await setup();
    for (let i = 0; i < 20; i++) expect((await rpc(h, `osk_${'B'.repeat(43)}`, 'ping')).res.status).toBe(401);
    expect((await rpc(h, `osk_${'B'.repeat(43)}`, 'ping')).res.status).toBe(429);
    expect((await rpc(h, key, 'ping')).res.status).toBe(429);
    const elsewhere = await h.call('/mcp', {
      json: { jsonrpc: '2.0', id: 1, method: 'ping' },
      authorization: `Bearer ${key}`,
      ip: 'elsewhere',
    });
    expect(elsewhere.status).toBe(200);
  });

  it('lastUsedAt：使うたびに更新。1 分以内は、間引く', async () => {
    const { h, key } = await setup();
    const used = async () =>
      ((await (await h.admin('/api/admin/keys')).json()) as { keys: { lastUsedAt: string | null }[] }).keys[0]
        ?.lastUsedAt;
    expect(await used()).toBeNull();
    await rpc(h, key, 'ping');
    const first = await used();
    expect(first).toBe(h.now());
    h.advance(30_000);
    await rpc(h, key, 'ping');
    expect(await used()).toBe(first);
    h.advance(31_000);
    await rpc(h, key, 'ping');
    expect(await used()).toBe(h.now());
  });
});

describe('/mcp：JSON-RPC', () => {
  it('initialize：版の交渉（未対応は 2025-11-25）・serverInfo・capabilities', async () => {
    const { h, key } = await setup();
    for (const [asked, expected] of [
      ['2025-11-25', '2025-11-25'],
      ['2025-06-18', '2025-06-18'],
      ['2025-03-26', '2025-03-26'],
      ['2024-11-05', '2025-11-25'],
      ['2099-01-01', '2025-11-25'],
    ] as const) {
      const { res, body } = await rpc(h, key, 'initialize', {
        protocolVersion: asked,
        capabilities: {},
        clientInfo: { name: 't', version: '1' },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(body).toMatchObject({
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: expected,
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'oshiete', version: '1.2.3' },
        },
      });
    }
    expect((await rpc(h, key, 'initialize', {})).body.error.code).toBe(-32602);
  });

  it('通知（initialized・ほか）は 202・本文なし。ping は {}。id は、そのまま返す（文字列も）', async () => {
    const { h, key } = await setup();
    const note = await rpc(h, key, 'notifications/initialized', undefined, null);
    expect(note.res.status).toBe(202);
    expect(await note.res.clone().text()).toBe('');
    expect((await rpc(h, key, 'notifications/cancelled', {}, null)).res.status).toBe(202);
    expect((await rpc(h, key, 'ping')).body).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    const res = await h.call('/mcp', {
      json: { jsonrpc: '2.0', id: 'abc', method: 'ping' },
      authorization: `Bearer ${key}`,
    });
    expect(((await res.json()) as { id: string }).id).toBe('abc');
    // クライアントからの応答（result）は、受けるだけ
    const answer = await h.call('/mcp', {
      json: { jsonrpc: '2.0', id: 9, result: {} },
      authorization: `Bearer ${key}`,
    });
    expect(answer.status).toBe(202);
  });

  it('プロトコルの誤り：知らないメソッド -32601・バッチ -32600・JSON でない -32700・形が違う -32600', async () => {
    const { h, key } = await setup();
    const unknown = await rpc(h, key, 'prompts/list');
    expect(unknown.res.status).toBe(200);
    expect(unknown.body.error.code).toBe(-32601);
    const batch = await h.call('/mcp', {
      json: [{ jsonrpc: '2.0', id: 1, method: 'ping' }],
      authorization: `Bearer ${key}`,
    });
    expect(batch.status).toBe(400);
    expect(((await batch.json()) as { error: { code: number } }).error.code).toBe(-32600);
    const broken = await h.app.request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: '{nope',
    });
    expect(broken.status).toBe(400);
    expect(((await broken.json()) as { error: { code: number } }).error.code).toBe(-32700);
    for (const bad of [{ id: 1, method: 'ping' }, { jsonrpc: '1.0', id: 1, method: 'ping' }, 'text', 42, null, {}]) {
      const res = await h.call('/mcp', { json: bad, authorization: `Bearer ${key}` });
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32600);
    }
  });

  it('Mcp-Protocol-Version：未対応の版は 400。対応の版・なしは通る', async () => {
    const { h, key } = await setup();
    for (const v of ['2025-11-25', '2025-06-18', '2025-03-26'])
      expect((await rpc(h, key, 'ping', undefined, 1, { 'mcp-protocol-version': v })).res.status).toBe(200);
    expect((await rpc(h, key, 'ping', undefined, 1, { 'mcp-protocol-version': '2024-11-05' })).res.status).toBe(400);
    expect((await rpc(h, key, 'ping', undefined, 1, { 'mcp-protocol-version': 'x' })).res.status).toBe(400);
  });

  it('tools/list：すべて oshiete_ 接頭・説明・additionalProperties:false。read/write の注釈。再発行は、ツールにない', async () => {
    const { h, key } = await setup();
    const { body } = await rpc(h, key, 'tools/list');
    const tools = body.result.tools as {
      name: string;
      description: string;
      inputSchema: Dyn;
      annotations: Record<string, boolean>;
    }[];
    const names = tools.map((t) => t.name);
    expect(names).toEqual([
      'oshiete_list_surveys',
      'oshiete_get_survey',
      'oshiete_get_definition',
      'oshiete_get_aggregate',
      'oshiete_get_responses',
      'oshiete_list_invites',
      'oshiete_validate_survey',
      'oshiete_get_authoring_guide',
      'oshiete_publish_survey',
      'oshiete_update_survey',
      'oshiete_set_status',
      'oshiete_set_deadline',
      'oshiete_set_password',
      'oshiete_delete_survey',
      'oshiete_add_invites',
      'oshiete_revoke_invite',
      'oshiete_remove_invite',
      'oshiete_set_invite_expiry',
      'oshiete_rename_invite',
    ]);
    expect(names.some((n) => /reissue/.test(n))).toBe(false);
    for (const t of tools) {
      expect(t.description.length, t.name).toBeGreaterThan(20);
      expect(t.inputSchema, t.name).toMatchObject({ type: 'object', additionalProperties: false });
      expect(Object.keys(t.inputSchema.properties ?? {}).length >= 0).toBe(true);
    }
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.oshiete_list_surveys?.annotations).toEqual({ readOnlyHint: true, destructiveHint: false });
    expect(byName.oshiete_publish_survey?.annotations).toEqual({ readOnlyHint: false, destructiveHint: false });
    expect(byName.oshiete_delete_survey?.annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
    expect(byName.oshiete_delete_survey?.description).toContain('元に戻せない');
    expect(byName.oshiete_delete_survey?.description).toContain('利用者の明示の依頼');
    expect(byName.oshiete_get_responses?.description).toContain('個人情報');
    expect(byName.oshiete_get_definition?.description).toContain('顧客向けの出力ではない');
    expect(byName.oshiete_publish_survey?.description).toContain('1 回だけ');
    expect(byName.oshiete_add_invites?.description).toContain('URL は返さない');
  });

  it('リソース：一覧と内容（text/markdown）。ないものは -32002。文書がなければ、空', async () => {
    const { h, key } = await setup();
    const list = (await rpc(h, key, 'resources/list')).body.result.resources as { uri: string; mimeType: string }[];
    expect(list.map((r) => [r.uri, r.mimeType])).toEqual([
      ['oshiete://guide/schema', 'text/markdown'],
      ['oshiete://guide/design', 'text/markdown'],
    ]);
    const schema = await rpc(h, key, 'resources/read', { uri: 'oshiete://guide/schema' });
    expect(schema.body.result.contents).toEqual([
      { uri: 'oshiete://guide/schema', mimeType: 'text/markdown', text: '# スキーマ\n定義の書き方' },
    ]);
    expect(
      (await rpc(h, key, 'resources/read', { uri: 'oshiete://guide/design' })).body.result.contents[0].text,
    ).toContain('質問の作り方');
    expect((await rpc(h, key, 'resources/read', { uri: 'oshiete://nothing' })).body.error.code).toBe(-32002);
    expect((await rpc(h, key, 'resources/read', {})).body.error.code).toBe(-32602);
    const bare = await setup({ guides: null });
    expect((await rpc(bare.h, bare.key, 'resources/list')).body.result.resources).toEqual([]);
    expect((await call(bare.h, bare.key, 'oshiete_get_authoring_guide')).value).toMatchObject({
      ok: false,
      kind: 'guide-unavailable',
    });
  });

  it('tools/call：知らないツール・引数の形の誤りは、プロトコルの誤り／ツールの誤り', async () => {
    const { h, key } = await setup();
    expect((await rpc(h, key, 'tools/call', { name: 'oshiete_nothing', arguments: {} })).body.error.code).toBe(-32602);
    expect((await rpc(h, key, 'tools/call', {})).body.error.code).toBe(-32602);
    const extra = await call(h, key, 'oshiete_list_surveys', { unexpected: 1 });
    expect(extra).toMatchObject({ isError: true, value: { ok: false, kind: 'invalid-arguments' } });
    const wrongType = await call(h, key, 'oshiete_get_survey', { id: 5 });
    expect(wrongType.isError).toBe(true);
    expect((await call(h, key, 'oshiete_get_survey', {})).isError).toBe(true);
    expect((await call(h, key, 'oshiete_get_survey', { id: 'Bad_ID' })).value.kind).toBe('invalid-id');
    expect((await call(h, key, 'oshiete_get_survey', { id: 'none' })).value).toMatchObject({
      ok: false,
      kind: 'not-found',
    });
  });
});

describe('ツール：読み取り', () => {
  it('一覧・詳細・定義・集計・回答・招待者・検査・書き方', async () => {
    const { h, key } = await setup();
    const { password } = await publish(h, survey(), { share: 'distribute' });
    const jar = await enter(h, 'ops', String(password));
    await h.call('/api/s/ops/submit', { cookie: jar.header(), json: stateBody(someAnswers(), { finished: true }) });

    const list = await call(h, key, 'oshiete_list_surveys');
    expect(list.value.surveys).toEqual([
      {
        id: 'ops',
        title: '業務ヒアリング',
        share: 'distribute',
        access: 'password',
        status: 'open',
        effectiveStatus: 'open',
        deadline: null,
        respondents: { total: 1, submitted: 1, partial: 0 },
      },
    ]);
    const detail = await call(h, key, 'oshiete_get_survey', { id: 'ops' });
    expect(detail.value).toMatchObject({ id: 'ops', hasPassword: true });
    expect(detail.text).not.toContain(String(password));
    expect(detail.text).not.toMatch(/pbkdf2/);

    const def = await call(h, key, 'oshiete_get_definition', { id: 'ops' });
    expect(def.value.definition.purpose).toBe('SECRET-PURPOSE'); // 管理者用：intent を含む
    expect(def.value.hash).toBeTruthy();

    const agg = await call(h, key, 'oshiete_get_aggregate', { id: 'ops' });
    expect(agg.value.respondents).toEqual({ total: 1, submitted: 1, partial: 0 });
    expect(agg.value.questions.find((q: { id: string }) => q.id === 'tool')).toMatchObject({ n: 1 });

    const responses = await call(h, key, 'oshiete_get_responses', { id: 'ops' });
    expect(responses.value.total).toBe(1);
    expect(responses.value.responses[0]).toMatchObject({
      status: 'submitted',
      rid: expect.stringMatching(/^[0-9a-f]{8}$/),
    });
    expect(responses.value.responses[0].name).toBeUndefined();
    expect(responses.value.responses[0].answers.find((a: { id: string }) => a.id === 'tool')).toMatchObject({
      status: 'answered',
    });

    expect((await call(h, key, 'oshiete_list_invites', { id: 'ops' })).value).toMatchObject({
      ok: false,
      kind: 'not-invite-survey',
    });
    const guide = await call(h, key, 'oshiete_get_authoring_guide');
    expect(guide.value).toEqual({ schema: '# スキーマ\n定義の書き方', design: '# 設計\n質問の作り方' });
  });

  it('validate_survey：検査の結果（ok・errors・warnings・questions・estimateMinutes）。何も保存しない', async () => {
    const { h, key } = await setup();
    const ok = await call(h, key, 'oshiete_validate_survey', { definition: survey() });
    expect(ok.value).toMatchObject({
      ok: true,
      id: 'ops',
      errors: [],
      questions: 8,
      estimateMinutes: expect.any(Number),
    });
    expect(Array.isArray(ok.value.warnings)).toBe(true);
    const bad = await call(h, key, 'oshiete_validate_survey', { definition: { id: 'x', title: '', questions: [] } });
    expect(bad.isError).toBe(false);
    expect(bad.value.ok).toBe(false);
    expect(bad.value.errors.length).toBeGreaterThan(0);
    expect((await call(h, key, 'oshiete_validate_survey', { definition: 'text' })).value.ok).toBe(false);
    expect(await h.repo.listSurveys()).toEqual([]);
  });

  it('get_responses：ページ分け（limit・cursor・全件を重複なく）・誤りの引数・不正な cursor', async () => {
    const { h, key } = await setup();
    const { password } = await publish(h, survey(), { share: 'distribute' });
    const rids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const jar = await enter(h, 'ops', String(password));
      await h.call('/api/s/ops/state', {
        method: 'PUT',
        cookie: jar.header(),
        json: stateBody(someAnswers({ memo: { value: `回答 ${i}` } })),
      });
      h.advance(1000);
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    const pages: number[] = [];
    for (let guard = 0; guard < 10; guard++) {
      const page = await call(h, key, 'oshiete_get_responses', {
        id: 'ops',
        limit: 2,
        ...(cursor === undefined ? {} : { cursor }),
      });
      expect(page.value.total).toBe(5);
      pages.push(page.value.responses.length);
      for (const r of page.value.responses) seen.push(r.rid);
      cursor = page.value.nextCursor;
      if (cursor === undefined) break;
    }
    expect(pages).toEqual([2, 2, 1]);
    expect(new Set(seen).size).toBe(5);
    rids.push(...seen);
    const direct = (await call(h, key, 'oshiete_get_responses', { id: 'ops', limit: 200 })).value;
    expect(direct.responses.map((r: { rid: string }) => r.rid)).toEqual(seen);
    expect(direct.nextCursor).toBeUndefined();
    const defaulted = (await call(h, key, 'oshiete_get_responses', { id: 'ops' })).value;
    expect(defaulted.responses).toHaveLength(5);

    for (const bad of [{ limit: 0 }, { limit: 201 }, { limit: 1.5 }, { limit: '2' }, { cursor: 5 }]) {
      expect((await call(h, key, 'oshiete_get_responses', { id: 'ops', ...bad })).value.kind, JSON.stringify(bad)).toBe(
        'invalid-arguments',
      );
    }
    const badCursor = await call(h, key, 'oshiete_get_responses', { id: 'ops', cursor: 'deadbeef' });
    expect(badCursor).toMatchObject({ isError: true, value: { kind: 'invalid-input' } });
    expect(rids).toHaveLength(5);
  });

  it('結果は最大 200KB：回答のページは、入るぶんだけにして nextCursor。大きな定義は、先頭だけ（truncated）', async () => {
    const { h, key } = await setup();
    const { password } = await publish(h, survey(), { share: 'distribute' });
    const big = 'あ'.repeat(30_000); // 約 90KB
    for (let i = 0; i < 4; i++) {
      const jar = await enter(h, 'ops', String(password));
      await h.call('/api/s/ops/state', {
        method: 'PUT',
        cookie: jar.header(),
        json: stateBody(someAnswers({ memo: { value: `${big}${i}` } })),
      });
      h.advance(1000);
    }
    const first = await rpc(h, key, 'tools/call', {
      name: 'oshiete_get_responses',
      arguments: { id: 'ops', limit: 50 },
    });
    const text: string = first.body.result.content[0].text;
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(200 * 1024);
    const page = JSON.parse(text);
    expect(page).toMatchObject({ truncated: true, total: 4 });
    expect(page.responses.length).toBeLessThan(4);
    expect(page.nextCursor).toBe(page.responses.at(-1).rid);
    expect(page.note).toContain('nextCursor');
    // 続きを取ると、全部で 4 人（重複なし）
    const all = [...page.responses.map((r: { rid: string }) => r.rid)];
    let cursor: string | undefined = page.nextCursor;
    for (let guard = 0; guard < 6 && cursor !== undefined; guard++) {
      const next = (await call(h, key, 'oshiete_get_responses', { id: 'ops', limit: 50, cursor })).value;
      all.push(...next.responses.map((r: { rid: string }) => r.rid));
      cursor = next.nextCursor;
    }
    expect(new Set(all).size).toBe(4);

    // 大きな定義（500KB の説明）：先頭だけ。truncated と、続きの取り方
    const long = { ...survey('long'), description: 'x'.repeat(500_000) };
    await publish(h, long, { share: 'distribute', noPassword: true });
    const def = await rpc(h, key, 'tools/call', { name: 'oshiete_get_definition', arguments: { id: 'long' } });
    const defText: string = def.body.result.content[0].text;
    expect(new TextEncoder().encode(defText).length).toBeLessThanOrEqual(200 * 1024);
    expect(JSON.parse(defText)).toMatchObject({
      truncated: true,
      note: expect.stringContaining('oshiete_get_responses'),
    });
  });
});

describe('ツール：書き込み', () => {
  it('read のキーは、読み取りだけ：書き込みのツールは、isError「この API キーは、読み取り専用です」。何も変わらない', async () => {
    const h = mcpHarness();
    const read = await newKey(h, { name: '読み取り', scope: 'read' });
    await publish(h, survey(), { share: 'distribute', noPassword: true });
    const writes: [string, Record<string, unknown>][] = [
      ['oshiete_publish_survey', { definition: survey('new') }],
      ['oshiete_update_survey', { id: 'ops', definition: survey() }],
      ['oshiete_set_status', { id: 'ops', status: 'hidden' }],
      ['oshiete_set_deadline', { id: 'ops', deadline: '2030-01-01T00:00:00Z' }],
      ['oshiete_set_password', { id: 'ops', mode: 'auto' }],
      ['oshiete_delete_survey', { id: 'ops', confirmId: 'ops' }],
      ['oshiete_add_invites', { id: 'ops', names: ['a'] }],
      ['oshiete_revoke_invite', { id: 'ops', invite: 'a' }],
      ['oshiete_remove_invite', { id: 'ops', invite: 'a', confirmName: 'a' }],
      ['oshiete_set_invite_expiry', { id: 'ops', invite: 'a', expiresAt: null }],
      ['oshiete_rename_invite', { id: 'ops', invite: 'a', name: 'b' }],
    ];
    for (const [name, args] of writes) {
      const r = await call(h, read.secret, name, args);
      expect(r, name).toMatchObject({
        isError: true,
        value: { ok: false, kind: 'read-only-key', message: 'この API キーは、読み取り専用です' },
      });
    }
    expect((await h.repo.getSurvey('ops' as never))?.status).toBe('open');
    expect(await h.repo.getSurvey('new' as never)).toBeUndefined();
    expect((await call(h, read.secret, 'oshiete_list_surveys')).isError).toBe(false);
    expect((await call(h, read.secret, 'oshiete_validate_survey', { definition: survey() })).isError).toBe(false);
  });

  it('publish：検査・既存の公開と同じ規則。パスワードの自動は、この結果の 1 回だけ。ID の衝突は already-exists', async () => {
    const { h, key } = await setup();
    const auto = await call(h, key, 'oshiete_publish_survey', { definition: survey(), password: { mode: 'auto' } });
    expect(auto.isError).toBe(false);
    expect(auto.value).toMatchObject({
      ok: true,
      id: 'ops',
      url: `${ORIGIN}/s/ops`,
      share: 'distribute',
      access: 'password',
      status: 'open',
      password: expect.stringMatching(/^[a-z2-7]{4}(-[a-z2-7]{4}){3}$/),
    });
    // 作ったパスワードで、回答者が入れる
    expect((await h.call('/s/ops/unlock', { json: { password: auto.value.password } })).status).toBe(200);
    // 2 回目：衝突
    const again = await call(h, key, 'oshiete_publish_survey', { definition: survey() });
    expect(again).toMatchObject({ isError: true, value: { kind: 'already-exists' } });
    expect(again.text).not.toContain(auto.value.password);
    // 以降の読み取りに、パスワードは出ない
    for (const [name, args] of [
      ['oshiete_get_survey', { id: 'ops' }],
      ['oshiete_list_surveys', {}],
    ] as const) {
      expect((await call(h, key, name, args)).text, name).not.toContain(auto.value.password);
    }

    const custom = await call(h, key, 'oshiete_publish_survey', {
      definition: survey('mine'),
      password: { mode: 'custom', value: 'my-own-pw' },
      deadline: '2030-01-01T00:00:00Z',
    });
    expect(custom.value.password).toBeUndefined();
    expect(custom.value.deadline).toBe('2030-01-01T00:00:00.000Z');
    expect((await h.call('/s/mine/unlock', { json: { password: 'my-own-pw' } })).status).toBe(200);
    const none = await call(h, key, 'oshiete_publish_survey', {
      definition: survey('open'),
      password: { mode: 'none' },
    });
    expect(none.value.password).toBeUndefined();
    expect((await h.call('/s/open')).status).toBe(200);
    expect(
      (await call(h, key, 'oshiete_publish_survey', { definition: survey('nopw'), password: { mode: 'custom' } })).value
        .kind,
    ).toBe('invalid-arguments');
    expect(
      (await call(h, key, 'oshiete_publish_survey', { definition: { ...survey('bad'), sections: [] } })).value.kind,
    ).toBe('invalid-input');
    expect(
      (await call(h, key, 'oshiete_publish_survey', { definition: { ...survey('bad2'), id: 'Bad_ID' } })).value.kind,
    ).toBe('invalid-id');
    expect(
      (
        await call(h, key, 'oshiete_publish_survey', {
          definition: survey('combo'),
          share: 'collaborate',
          access: 'invite',
        })
      ).value.kind,
    ).toBe('invalid-input');
    expect(await h.repo.getSurvey('bad' as never)).toBeUndefined();
    const invite = await call(h, key, 'oshiete_publish_survey', { definition: survey('inv'), access: 'invite' });
    expect(invite.value).toMatchObject({ ok: true, access: 'invite' });
    expect(invite.value.password).toBeUndefined();
  });

  it('update_survey：回答がないときだけ（hash が変わる・id/share/access/期限/パスワードは同じ）。回答があれば has-responses（件数つき）', async () => {
    const { h, key } = await setup();
    const { password } = await publish(h, survey(), { share: 'distribute', deadline: '2030-01-01T00:00:00Z' });
    const before = await h.repo.getSurvey('ops' as never);
    const changed = { ...survey(), title: '改題' };
    const ok = await call(h, key, 'oshiete_update_survey', { id: 'ops', definition: changed });
    expect(ok.value).toEqual({ ok: true, hash: expect.any(String) });
    expect(ok.text).not.toContain('改題'); // definition は、返さない
    const after = await h.repo.getSurvey('ops' as never);
    expect(after?.title).toBe('改題');
    expect(after?.hash).not.toBe(before?.hash);
    expect(after).toMatchObject({
      share: 'distribute',
      access: 'password',
      deadline: before?.deadline,
      passwordHash: before?.passwordHash,
      passwordVersion: before?.passwordVersion,
      status: 'open',
    });

    expect(
      (await call(h, key, 'oshiete_update_survey', { id: 'ops', definition: { ...changed, id: 'other' } })).value.kind,
    ).toBe('invalid-input');
    expect(
      (await call(h, key, 'oshiete_update_survey', { id: 'ops', definition: { ...changed, sections: [] } })).value.kind,
    ).toBe('invalid-input');
    expect(
      (await call(h, key, 'oshiete_update_survey', { id: 'none', definition: { ...changed, id: 'none' } })).value.kind,
    ).toBe('not-found');

    const jar = await enter(h, 'ops', String(password));
    await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    const blocked = await call(h, key, 'oshiete_update_survey', {
      id: 'ops',
      definition: { ...changed, title: 'さらに' },
    });
    expect(blocked).toMatchObject({ isError: true, value: { ok: false, kind: 'has-responses' } });
    expect(blocked.value.message).toContain('1 件');
    expect(blocked.value.message).toContain('新しい ID で公開し直すか');
    expect((await h.repo.getSurvey('ops' as never))?.title).toBe('改題');
  });

  it('set_status・set_deadline・set_password：状態・期限・パスワード（招待は not-password-survey）', async () => {
    const { h, key } = await setup();
    const { password } = await publish(h, survey(), { share: 'distribute' });
    const jar = await enter(h, 'ops', String(password));
    const put = () =>
      h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    expect(
      (await call(h, key, 'oshiete_set_status', { id: 'ops', status: 'closed', message: '終了です' })).value,
    ).toMatchObject({ ok: true, status: 'closed', effectiveStatus: 'closed' });
    expect((await put()).status).toBe(409);
    expect((await json(await h.call('/api/s/ops/state', { cookie: jar.header() }))).meta).toMatchObject({
      closeMessage: '終了です',
    });
    expect((await call(h, key, 'oshiete_set_status', { id: 'ops', status: 'hidden' })).value.effectiveStatus).toBe(
      'hidden',
    );
    expect((await h.call('/s/ops')).status).toBe(404);
    expect((await call(h, key, 'oshiete_set_status', { id: 'ops', status: 'open' })).value).toMatchObject({
      status: 'open',
      effectiveStatus: 'open',
    });
    expect((await put()).status).toBe(200);
    expect((await call(h, key, 'oshiete_set_status', { id: 'ops', status: 'broken' })).value.kind).toBe(
      'invalid-arguments',
    );

    const deadline = await call(h, key, 'oshiete_set_deadline', { id: 'ops', deadline: '2026-12-06T00:30:00Z' });
    expect(deadline.value).toMatchObject({ ok: true, deadline: '2026-12-06T00:30:00.000Z', status: 'open' });
    h.advance(31 * MIN);
    expect((await put()).status).toBe(409);
    expect((await call(h, key, 'oshiete_set_deadline', { id: 'ops', deadline: null })).value.deadline).toBeNull();
    expect((await put()).status).toBe(200);
    expect((await call(h, key, 'oshiete_set_deadline', { id: 'ops', deadline: 'soon' })).value.kind).toBe(
      'invalid-input',
    );
    expect((await call(h, key, 'oshiete_set_deadline', { id: 'ops' })).value.kind).toBe('invalid-arguments');

    const auto = await call(h, key, 'oshiete_set_password', { id: 'ops', mode: 'auto' });
    expect(auto.value.password).toMatch(/^[a-z2-7]{4}(-[a-z2-7]{4}){3}$/);
    expect((await h.call('/api/s/ops/state', { cookie: jar.header() })).status).toBe(401); // 古いクッキーは、無効
    const custom = await call(h, key, 'oshiete_set_password', { id: 'ops', mode: 'custom', value: 'new-pass' });
    expect(custom.value).toEqual({ ok: true });
    expect((await h.call('/s/ops/unlock', { json: { password: 'new-pass' } })).status).toBe(200);
    expect((await call(h, key, 'oshiete_set_password', { id: 'ops', mode: 'custom' })).value.kind).toBe(
      'invalid-arguments',
    );
    expect((await call(h, key, 'oshiete_set_password', { id: 'ops', mode: 'none' })).value).toEqual({ ok: true });
    expect((await h.call('/s/ops')).status).toBe(200);

    await call(h, key, 'oshiete_publish_survey', { definition: survey('inv'), access: 'invite' });
    expect((await call(h, key, 'oshiete_set_password', { id: 'inv', mode: 'auto' })).value.kind).toBe(
      'not-password-survey',
    );
  });

  it('delete_survey：confirmId が違えば何もしない。回答があるとき、confirmResponses が回答者数と違えば何もしない（件数を書く）', async () => {
    const { h, key } = await setup();
    const { password } = await publish(h, survey(), { share: 'distribute' });
    for (let i = 0; i < 2; i++) {
      const jar = await enter(h, 'ops', String(password));
      await h.call('/api/s/ops/state', { method: 'PUT', cookie: jar.header(), json: stateBody(someAnswers()) });
    }
    const wrongId = await call(h, key, 'oshiete_delete_survey', { id: 'ops', confirmId: 'other', confirmResponses: 2 });
    expect(wrongId).toMatchObject({ isError: true, value: { kind: 'confirm-mismatch' } });
    const missing = await call(h, key, 'oshiete_delete_survey', { id: 'ops', confirmId: 'ops' });
    expect(missing).toMatchObject({ isError: true, value: { kind: 'confirm-mismatch' } });
    expect(missing.value.message).toContain('2 件');
    const wrongCount = await call(h, key, 'oshiete_delete_survey', {
      id: 'ops',
      confirmId: 'ops',
      confirmResponses: 1,
    });
    expect(wrongCount.isError).toBe(true);
    expect(wrongCount.value.message).toContain('2 件');
    expect(await h.repo.getSurvey('ops' as never)).toBeDefined();
    expect(await h.repo.listResponses('ops' as never)).toHaveLength(2);

    expect(
      (await call(h, key, 'oshiete_delete_survey', { id: 'ops', confirmId: 'ops', confirmResponses: 2 })).value,
    ).toEqual({ ok: true, deleted: 'ops', responses: 2 });
    expect(await h.repo.getSurvey('ops' as never)).toBeUndefined();
    expect(await h.repo.listResponses('ops' as never)).toEqual([]);
    expect((await call(h, key, 'oshiete_delete_survey', { id: 'ops', confirmId: 'ops' })).value.kind).toBe('not-found');
    // 回答がなければ、confirmResponses は要らない
    await call(h, key, 'oshiete_publish_survey', { definition: survey('empty'), password: { mode: 'none' } });
    expect((await call(h, key, 'oshiete_delete_survey', { id: 'empty', confirmId: 'empty' })).value).toMatchObject({
      ok: true,
      responses: 0,
    });
  });

  it('共同回答のアンケートも、公開・状態・削除できる（部屋に知らせる）', async () => {
    const { h, key } = await setup();
    const made = await call(h, key, 'oshiete_publish_survey', {
      definition: survey('team'),
      share: 'collaborate',
      password: { mode: 'none' },
    });
    expect(made.value).toMatchObject({ ok: true, share: 'collaborate' });
    expect((await call(h, key, 'oshiete_set_status', { id: 'team', status: 'closed' })).value.status).toBe('closed');
    expect(
      (await call(h, key, 'oshiete_update_survey', { id: 'team', definition: { ...survey('team'), title: '共同' } }))
        .value.ok,
    ).toBe(true);
    expect((await call(h, key, 'oshiete_delete_survey', { id: 'team', confirmId: 'team' })).value.ok).toBe(true);
  });
});

describe('ツール：招待（URL・token は、結果に出さない）', () => {
  it('追加・一覧・取り消し・期限・名前・削除（名前の確認）。名前か inv_… で指せる', async () => {
    const { h, key } = await setup();
    await call(h, key, 'oshiete_publish_survey', { definition: survey(), access: 'invite' });
    const added = await call(h, key, 'oshiete_add_invites', {
      id: 'ops',
      names: [' 山田 ', '佐藤'],
      expiresAt: '2030-01-01T00:00:00Z',
    });
    expect(added.value).toMatchObject({
      ok: true,
      count: 2,
      invites: [{ name: '山田', expiresAt: '2030-01-01T00:00:00.000Z' }, { name: '佐藤' }],
    });
    expect(added.value.note).toContain('URL は返しません');
    expect(added.value.note).toContain('URL を再発行');
    const [a] = added.value.invites;
    expect(a.id).toMatch(/^inv_[0-9a-f]{32}$/);

    const dup = await call(h, key, 'oshiete_add_invites', { id: 'ops', names: ['新', '山田'] });
    expect(dup).toMatchObject({ isError: true, value: { kind: 'duplicate-name' } });
    expect((await call(h, key, 'oshiete_add_invites', { id: 'ops', names: [''] })).value.kind).toBe('invalid-name');

    const list = await call(h, key, 'oshiete_list_invites', { id: 'ops' });
    expect(list.value.invites.map((i: { name: string; status: string }) => [i.name, i.status])).toEqual([
      ['山田', 'unopened'],
      ['佐藤', 'unopened'],
    ]);
    expect(list.value.tally).toMatchObject({ total: 2, unopened: 2 });

    expect(
      (await call(h, key, 'oshiete_rename_invite', { id: 'ops', invite: '山田', name: '山田 太郎' })).value,
    ).toEqual({ ok: true });
    expect((await call(h, key, 'oshiete_rename_invite', { id: 'ops', invite: a.id, name: '佐藤' })).value.kind).toBe(
      'duplicate-name',
    );
    expect(
      (await call(h, key, 'oshiete_set_invite_expiry', { id: 'ops', invite: '山田 太郎', expiresAt: null })).value,
    ).toEqual({ ok: true });
    expect((await call(h, key, 'oshiete_revoke_invite', { id: 'ops', invite: a.id })).value).toEqual({ ok: true });
    const revoked = (await call(h, key, 'oshiete_list_invites', { id: 'ops' })).value.invites[0];
    expect(revoked).toMatchObject({ name: '山田 太郎', status: 'revoked', expiresAt: null });

    expect(
      await call(h, key, 'oshiete_remove_invite', { id: 'ops', invite: '佐藤', confirmName: '違う名前' }),
    ).toMatchObject({ isError: true, value: { kind: 'confirm-mismatch' } });
    expect((await call(h, key, 'oshiete_list_invites', { id: 'ops' })).value.invites).toHaveLength(2);
    expect(
      (await call(h, key, 'oshiete_remove_invite', { id: 'ops', invite: '佐藤', confirmName: '佐藤' })).value,
    ).toMatchObject({ ok: true });
    expect((await call(h, key, 'oshiete_list_invites', { id: 'ops' })).value.invites).toHaveLength(1);
    expect((await call(h, key, 'oshiete_revoke_invite', { id: 'ops', invite: '山田' })).value.kind).toBe(
      'invite-not-found',
    );
    expect(
      (await call(h, key, 'oshiete_revoke_invite', { id: 'ops', invite: `inv_${'0'.repeat(32)}` })).value.kind,
    ).toBe('invite-not-found');
  });

  it('すべてのツールの結果（成功・失敗）に、招待の URL（/i/）と token が、出ない', async () => {
    const { h, key } = await setup();
    await call(h, key, 'oshiete_publish_survey', { definition: survey(), access: 'invite' });
    const added = await h.admin('/api/admin/surveys/ops/invites', { json: { names: ['山田', '佐藤'] } });
    const urls = ((await added.json()) as { invites: { url: string; id: string; name: string }[] }).invites;
    const tokens = urls.map((i) => i.url.split('/i/')[1] ?? '?');
    expect(tokens.every((t) => t.length === 43)).toBe(true);
    const jar = new Jar().take(await h.call(new URL(urls[0]?.url ?? '').pathname));
    await h.call('/api/s/ops/submit', { cookie: jar.header(), json: stateBody(someAnswers(), { finished: true }) });

    const outputs: string[] = [];
    const run = async (name: string, args: Record<string, unknown> = {}): Promise<void> => {
      outputs.push((await call(h, key, name, args)).text);
    };
    for (const [name, args] of [
      ['oshiete_list_surveys', {}],
      ['oshiete_get_survey', { id: 'ops' }],
      ['oshiete_get_definition', { id: 'ops' }],
      ['oshiete_get_aggregate', { id: 'ops' }],
      ['oshiete_get_responses', { id: 'ops' }],
      ['oshiete_list_invites', { id: 'ops' }],
      ['oshiete_add_invites', { id: 'ops', names: ['鈴木'] }],
      ['oshiete_add_invites', { id: 'ops', names: ['鈴木'] }],
      ['oshiete_revoke_invite', { id: 'ops', invite: '佐藤' }],
      ['oshiete_set_invite_expiry', { id: 'ops', invite: '山田', expiresAt: '2031-01-01T00:00:00Z' }],
      ['oshiete_rename_invite', { id: 'ops', invite: '山田', name: '山田 二郎' }],
      ['oshiete_remove_invite', { id: 'ops', invite: '鈴木', confirmName: 'x' }],
      ['oshiete_remove_invite', { id: 'ops', invite: '鈴木', confirmName: '鈴木' }],
      ['oshiete_set_status', { id: 'ops', status: 'closed' }],
      ['oshiete_update_survey', { id: 'ops', definition: survey() }],
      ['oshiete_delete_survey', { id: 'ops', confirmId: 'ops' }],
      ['oshiete_set_password', { id: 'ops', mode: 'auto' }],
    ] as const) {
      await run(name, args);
    }
    // 記名の回答には、名前が出る（個人情報）。URL・token は、出ない
    const joined = outputs.join('\n');
    expect(joined).toContain('山田');
    expect(joined).not.toContain('/i/');
    for (const t of tokens) expect(joined).not.toContain(t);
    expect(joined).not.toMatch(/[A-Za-z0-9_-]{43}/);
  });
});

describe('秘密を、結果・エラー・ログに出さない', () => {
  it('API キー（osk_…）は、どの応答・ログにも、出ない（作成の応答を除く）', async () => {
    const logs = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'info'),
    ];
    for (const l of logs) l.mockImplementation(() => undefined);
    try {
      const { h, key } = await setup();
      const seen: string[] = [];
      const collect = async (res: Response): Promise<void> => {
        seen.push(await res.clone().text());
        for (const [k, v] of res.headers) seen.push(`${k}: ${v}`);
      };
      for (const [method, params] of [
        ['initialize', { protocolVersion: '2025-11-25' }],
        ['tools/list', undefined],
        ['tools/call', { name: 'oshiete_list_surveys', arguments: {} }],
        ['tools/call', { name: 'oshiete_get_survey', arguments: { id: 'none' } }],
        ['tools/call', { name: 'oshiete_nothing', arguments: {} }],
        ['resources/list', undefined],
        ['nothing/here', undefined],
      ] as const) {
        const res = await h.call('/mcp', {
          json: { jsonrpc: '2.0', id: 1, method, params },
          authorization: `Bearer ${key}`,
        });
        await collect(res);
      }
      await collect(
        await h.call('/mcp', {
          json: { jsonrpc: '2.0', id: 1, method: 'ping' },
          authorization: `Bearer ${key.slice(0, 20)}`,
        }),
      );
      await collect(await h.call('/mcp', { method: 'GET', authorization: `Bearer ${key}` }));
      await collect(
        await h.call('/mcp', {
          json: { jsonrpc: '2.0', id: 1, method: 'ping' },
          authorization: `Bearer ${key}`,
          headers: { origin: 'https://evil.example' },
        }),
      );
      await collect(await h.admin('/api/admin/keys'));
      for (const text of seen) {
        expect(text).not.toContain(key);
        expect(text).not.toContain(key.slice(4));
      }
      for (const l of logs) expect(l).not.toHaveBeenCalled();
    } finally {
      for (const l of logs) l.mockRestore();
    }
  });

  it('保存先が壊れて 500 相当（Defect）になっても、キーも内部の詳細も、応答にもログにも出さない', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { h, key } = await setup();
      const original = h.repo.listSurveys.bind(h.repo);
      h.repo.listSurveys = async () => {
        throw new Error('保存先が壊れています');
      };
      const { res, body } = await rpc(h, key, 'tools/call', { name: 'oshiete_list_surveys', arguments: {} });
      expect(res.status).toBe(200);
      expect(body.error).toEqual({ code: -32603, message: 'サーバーの内部エラーです' });
      expect(JSON.stringify(body)).not.toContain('壊れて');
      expect(JSON.stringify(error.mock.calls.map((c) => String(c[1] ?? c[0])))).not.toContain(key);
      h.repo.listSurveys = original;
    } finally {
      error.mockRestore();
    }
  });
});

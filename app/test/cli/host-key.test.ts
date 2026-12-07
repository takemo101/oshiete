// CLI（ホスト型）：host key add|list|delete（MCP の API キー）。管理者 API は、契約どおりの偽物（test/support/host-fakes.ts）。
// **キーの秘密（osk_…）が、出力に出ないこと**が、中心の確認。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACCESS_CLIENT_ID, ACCESS_CLIENT_SECRET, ADMIN_USER } from '../support/host-fakes';
import { type Run, type Workspace, workspace, writeJson } from './helpers';

let ws: Workspace;
beforeEach(() => {
  ws = workspace();
});
afterEach(async () => {
  await ws.cleanup();
});

const URL_BASE = 'https://survey.example.workers.dev';
const run = (root: string, argv: readonly string[]): Promise<Run> => ws.run([...argv, '--root', root], { cwd: root });
const everything = (r: Run): string => `${r.stdout}${r.stderr}`;
const errorsOf = (r: Run): string => (r.get('errors') as string[]).join('\n');
const SECRET_SHAPE = /osk_[A-Za-z0-9_-]{43}/;

function project(): string {
  const root = ws.work();
  writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
  return root;
}

/** 秘密が、画面に出ていないこと（形も、偽のホストが持つ実物も、ない） */
function expectNoSecrets(r: Run): void {
  const all = everything(r);
  expect(all).not.toMatch(SECRET_SHAPE);
  for (const k of ws.host.api.keys) expect(all).not.toContain(k.secret);
}

describe('host key add', () => {
  it('秘密を --out（権限 600・1 行）にだけ書く。出力は、{ok,id,name,prefix,scope,…,out,note}（秘密なし）', async () => {
    const root = project();
    const r = await run(root, ['host', 'key', 'add', '--name', 'Claude Code', '--out', 'keys/claude.txt']);
    expect(r.code).toBe(0);
    const key = ws.host.api.keys[0];
    if (!key) throw new Error('キーができていない');
    expect(r.json).toMatchObject({
      ok: true,
      id: key.id,
      name: 'Claude Code',
      prefix: key.secret.slice(0, 10),
      scope: 'full',
      unlimited: true,
      out: path.join(root, 'keys/claude.txt'),
    });
    expect(r.get('expiresAt')).toBeUndefined();
    expectNoSecrets(r);
    const file = path.join(root, 'keys/claude.txt');
    expect(fs.readFileSync(file, 'utf8')).toBe(`${key.secret}\n`);
    expect(key.secret).toMatch(SECRET_SHAPE);
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(ws.host.api.requests.at(-1)?.body).toEqual({ name: 'Claude Code', scope: 'full' });
  });

  it('--scope read・--expires（UTC に正規化）を送る。--days は、今から n 日', async () => {
    const root = project();
    const a = await run(root, [
      'host',
      'key',
      'add',
      '--name',
      'a',
      '--scope',
      'read',
      '--expires',
      '2099-01-01T09:00:00+09:00',
      '--out',
      'a.txt',
    ]);
    expect(a.code).toBe(0);
    expect(a.json).toMatchObject({ scope: 'read', expiresAt: '2099-01-01T00:00:00.000Z' });
    expect(a.get('unlimited')).toBeUndefined();
    expect(ws.host.api.requests.at(-1)?.body).toEqual({
      name: 'a',
      scope: 'read',
      expiresAt: '2099-01-01T00:00:00.000Z',
    });
    const b = await run(root, ['host', 'key', 'add', '--name', 'b', '--days', '30', '--out', 'b.txt']);
    expect(b.code).toBe(0);
    const sent = (ws.host.api.requests.at(-1)?.body as { expiresAt: string } | undefined)?.expiresAt ?? '';
    const days = (Date.parse(sent) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expectNoSecrets(a);
    expectNoSecrets(b);
  });

  it('--expires と --days は、同時に使えない。どちらも、通信の前に断る', async () => {
    const root = project();
    const r = await run(root, [
      'host',
      'key',
      'add',
      '--name',
      'a',
      '--expires',
      '2099-01-01T00:00:00Z',
      '--days',
      '7',
      '--out',
      'a.txt',
    ]);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('同時に使えません');
    expect(ws.host.api.requests).toHaveLength(0);
    expect(ws.host.api.keys).toHaveLength(0);
  });

  it.each([
    [['--days', '0'], '--days'],
    [['--days', '1.5'], '--days'],
    [['--days', 'abc'], '--days'],
    [['--expires', '2020-01-01T00:00:00Z'], '未来'],
    [['--expires', 'tomorrow'], 'ISO'],
    [['--scope', 'admin'], '--scope'],
  ])('不正な指定 %j は、通信の前に断る', async (extra, word) => {
    const root = project();
    const r = await run(root, ['host', 'key', 'add', '--name', 'a', ...extra, '--out', 'a.txt']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain(word);
    expect(ws.host.api.requests).toHaveLength(0);
  });

  it('--name・--out がなければ、通信せずに断る（秘密を、画面に出さないため）', async () => {
    const root = project();
    const noOut = await run(root, ['host', 'key', 'add', '--name', 'a']);
    expect(noOut.code).toBe(1);
    expect(errorsOf(noOut)).toContain('--out');
    const noName = await run(root, ['host', 'key', 'add', '--out', 'a.txt']);
    expect(noName.code).toBe(1);
    expect(errorsOf(noName)).toContain('--name');
    expect((await run(root, ['host', 'key', 'add', '--name', 'a', '--name', 'b', '--out', 'a.txt'])).code).toBe(1);
    expect((await run(root, ['host', 'key', 'add', '--name', '   ', '--out', 'a.txt'])).code).toBe(1);
    expect(ws.host.api.requests).toHaveLength(0);
    expect(ws.host.api.keys).toHaveLength(0);
  });

  it('--out が既にあれば、キーを作る前に断る。--force は、上書きして 600', async () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'k.txt'), 'old', { mode: 0o644 });
    const r = await run(root, ['host', 'key', 'add', '--name', 'a', '--out', 'k.txt']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('--force');
    expect(ws.host.api.requests).toHaveLength(0);
    expect(fs.readFileSync(path.join(root, 'k.txt'), 'utf8')).toBe('old');
    const forced = await run(root, ['host', 'key', 'add', '--name', 'a', '--out', 'k.txt', '--force']);
    expect(forced.code).toBe(0);
    expect(fs.readFileSync(path.join(root, 'k.txt'), 'utf8')).toMatch(/^osk_/);
    if (process.platform !== 'win32') expect(fs.statSync(path.join(root, 'k.txt')).mode & 0o777).toBe(0o600);
  });

  it('秘密を書けなかったら、秘密を出さずに、消して作り直すよう案内する', async () => {
    if (process.getuid?.() === 0) return; // root は、書けてしまう
    const root = project();
    const dir = path.join(root, 'locked');
    fs.mkdirSync(dir);
    ws.host.api.override = (req) => {
      if (req.method === 'POST' && req.path.endsWith('/keys')) fs.chmodSync(dir, 0o500);
      return undefined;
    };
    try {
      const r = await run(root, ['host', 'key', 'add', '--name', 'a', '--out', 'locked/k.txt']);
      expect(r.code).toBe(1);
      expect(errorsOf(r)).toContain('host key delete');
      expect(r.get('id')).toBe(ws.host.api.keys[0]?.id);
      expectNoSecrets(r);
    } finally {
      fs.chmodSync(dir, 0o700);
    }
  });

  it('サーバーの 400（invalid-key）・409（key-limit）は、日本語で出す。秘密は、出さない', async () => {
    const root = project();
    ws.host.api.override = () =>
      new Response(
        JSON.stringify({ ok: false, kind: 'key-limit', error: '上限です', message: '上限です', errors: ['上限です'] }),
        { status: 409 },
      );
    const limit = await run(root, ['host', 'key', 'add', '--name', 'a', '--out', 'a.txt']);
    expect(limit.code).toBe(1);
    expect(errorsOf(limit)).toContain('50 個');
    expect(fs.existsSync(path.join(root, 'a.txt'))).toBe(false);
    ws.host.api.override = () =>
      new Response(
        JSON.stringify({
          ok: false,
          kind: 'invalid-key',
          error: '名前が不正です',
          message: '名前が不正です',
          errors: ['名前が不正です'],
        }),
        { status: 400 },
      );
    const bad = await run(root, ['host', 'key', 'add', '--name', 'a', '--out', 'b.txt']);
    expect(bad.code).toBe(1);
    expect(errorsOf(bad)).toContain('名前が不正です');
  });

  it('access（サービストークン）でも、同じ。サービストークンの Secret も、出ない', async () => {
    const root = project();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, auth: 'access' });
    ws.host.api.auth = 'access';
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_ID = ACCESS_CLIENT_ID;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_SECRET = ACCESS_CLIENT_SECRET;
    const r = await run(root, ['host', 'key', 'add', '--name', 'a', '--out', 'a.txt']);
    expect(r.code).toBe(0);
    expect(everything(r)).not.toContain(ACCESS_CLIENT_SECRET);
    expectNoSecrets(r);
  });
});

describe('host key list・delete', () => {
  async function withKeys(): Promise<string> {
    const root = project();
    for (const name of ['Claude Code', 'Cursor'])
      expect((await run(root, ['host', 'key', 'add', '--name', name, '--out', `${name}.txt`])).code).toBe(0);
    return root;
  }

  it('list は、{ok,total,keys}。秘密を含まない（prefix・状態は、ある）', async () => {
    const root = await withKeys();
    const expired = ws.host.api.keys[1];
    if (expired) expired.expiresAt = '2020-01-01T00:00:00.000Z';
    const r = await run(root, ['host', 'key', 'list']);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({ ok: true, total: 2 });
    expect(r.get('keys.0')).toMatchObject({ name: 'Claude Code', scope: 'full', status: 'active', lastUsedAt: null });
    expect(r.get('keys.1.status')).toBe('expired');
    expect(r.get('keys.0.secret')).toBeUndefined();
    expectNoSecrets(r);
  });

  it('delete は、id でも名前でも消す。消したキーは、一覧から消える', async () => {
    const root = await withKeys();
    const [first, second] = ws.host.api.keys;
    if (!first || !second) throw new Error('キーがない');
    const byName = await run(root, ['host', 'key', 'delete', 'Claude Code']);
    expect(byName.json).toMatchObject({ ok: true, id: first.id, name: 'Claude Code' });
    expectNoSecrets(byName);
    const byId = await run(root, ['host', 'key', 'delete', second.id]);
    expect(byId.code).toBe(0);
    expect(ws.host.api.keys).toHaveLength(0);
  });

  it('名前が複数に一致したら、エラー（id で指す）。見つからない・指定なしも、断る', async () => {
    const root = await withKeys();
    const first = ws.host.api.keys[0];
    if (!first) throw new Error('キーがない');
    ws.host.api.keys.push({ ...first, id: 'key_dup', secret: 'osk_dup' });
    const dup = await run(root, ['host', 'key', 'delete', 'Claude Code']);
    expect(dup.code).toBe(1);
    expect(errorsOf(dup)).toContain('複数');
    expect((await run(root, ['host', 'key', 'delete', 'key_dup'])).code).toBe(0);
    const none = await run(root, ['host', 'key', 'delete', '誰もいない']);
    expect(none.code).toBe(1);
    expect(errorsOf(none)).toContain('見つかりません');
    expect((await run(root, ['host', 'key', 'delete'])).code).toBe(1);
    expect(ws.host.api.requests.filter((q) => q.method === 'DELETE')).toHaveLength(1);
  });

  it('サーバーの 404（key-not-found）は、日本語で出す', async () => {
    const root = await withKeys();
    const first = ws.host.api.keys[0];
    ws.host.api.override = (req) =>
      req.method === 'DELETE'
        ? new Response(JSON.stringify({ ok: false, kind: 'key-not-found', error: 'x', message: 'x', errors: ['x'] }), {
            status: 404,
          })
        : undefined;
    const r = await run(root, ['host', 'key', 'delete', first?.id ?? '']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('host key list');
  });

  it('destroy のバックアップには、キーを含めない', async () => {
    const root = await withKeys();
    await run(root, ['host', 'init', '--name', 'my-proj']);
    ws.host.api.requests.length = 0;
    const r = await run(root, ['host', 'destroy', '--backup', 'backup', '--confirm', 'my-proj']);
    expect(r.code).toBe(0);
    expect(ws.host.api.requests.some((q) => q.path.includes('/keys'))).toBe(false);
  });

  it('未知のサブコマンドは、使えるものを出す。ヘルプに、使い方が出る', async () => {
    const r = await ws.run(['host', 'key', 'nope']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('delete');
    const help = await ws.run(['host', 'key', '--help']);
    for (const w of ['--out', '--scope', '--expires', '--days', 'unlimited', '秘密']) expect(help.stdout).toContain(w);
    expect((await ws.run(['--help'])).stdout).toContain('host key');
  });
});

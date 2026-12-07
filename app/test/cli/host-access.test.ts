// CLI（ホスト型）：管理者の認証の方式 access（Cloudflare Access）。deploy の vars・管理者の一覧・サービストークンのヘッダー。
// 管理者 API・wrangler は、偽物（test/support/host-fakes.ts）。実際の Cloudflare には触らない。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stripJsonc } from '../../src/cli/commands/host/wrangler-config';
import { demoSurvey } from '../support/demo-survey';
import {
  ACCESS_CLIENT_ID,
  ACCESS_CLIENT_SECRET,
  ADMIN_PASSWORD,
  ADMIN_USER,
  OLD_WRANGLER,
} from '../support/host-fakes';
import { type Run, type Workspace, workspace, writeJson } from './helpers';

let ws: Workspace;
beforeEach(() => {
  ws = workspace();
});
afterEach(async () => {
  await ws.cleanup();
});

const URL_BASE = 'https://survey.example.workers.dev';
const TEAM = 'myteam';
const AUD = 'a1b2c3d4'.repeat(8);
const ADMINS = `Me@Example.com\ntoken:${ACCESS_CLIENT_ID}\n`;
const ACCESS_FLAGS = ['--auth', 'access', '--access-team', TEAM, '--access-aud', AUD] as const;

const run = (root: string, argv: readonly string[]): Promise<Run> => ws.run([...argv, '--root', root], { cwd: root });
const everything = (r: Run): string => `${r.stdout}${r.stderr}`;
const errorsOf = (r: Run): string => (r.get('errors') as string[]).join('\n');

const hostJson = (root: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(root, '.oshiete', 'host.json'), 'utf8'));
const varsOf = (file: string): Record<string, string> =>
  (JSON.parse(stripJsonc(fs.readFileSync(file, 'utf8'))) as { vars?: Record<string, string> }).vars ?? {};

describe('host deploy --auth access', () => {
  async function initialized(): Promise<{ root: string; dir: string; file: string }> {
    const root = ws.work();
    await run(root, ['host', 'init', '--name', 'my-proj']);
    const dir = path.join(root, 'oshiete-host');
    return { root, dir, file: path.join(dir, 'wrangler.jsonc') };
  }

  async function accessDeploy(extra: readonly string[] = []): Promise<{ root: string; file: string; r: Run }> {
    const p = await initialized();
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined; // access では、いらない
    fs.writeFileSync(path.join(p.root, 'admins.txt'), ADMINS);
    const r = await run(p.root, ['host', 'deploy', ...ACCESS_FLAGS, '--admins-file', 'admins.txt', ...extra]);
    return { ...p, r };
  }

  it('vars を書き、管理者の一覧は標準入力で渡す。host.json は auth:access（user なし）。出力に、Access の作り方（管理者の経路だけ）が出る', async () => {
    const { root, file, r } = await accessDeploy();
    expect(r.code).toBe(0);
    expect(r.get('auth')).toBe('access');
    expect(varsOf(file)).toEqual({ OSHIETE_AUTH: 'access', OSHIETE_ACCESS_TEAM: TEAM, OSHIETE_ACCESS_AUD: AUD });
    const calls = ws.host.runner.calls;
    expect(calls.map((c) => c.args.slice(2).join(' '))).toEqual([
      'd1 create my-proj-db',
      'd1 execute my-proj-db --remote --file schema.sql',
      'secret put OSHIETE_ADMINS',
      'secret put OSHIETE_SESSION_SECRET',
      'deploy',
    ]);
    expect(calls[2]?.stdin).toBe(`Me@Example.com\ntoken:${ACCESS_CLIENT_ID}`);
    expect(hostJson(root)).toEqual({
      url: ws.host.runner.workersUrl,
      auth: 'access',
      adminsSet: true,
      sessionSecretSet: true,
    });
    const next = (r.get('next') as string[]).join('\n');
    expect(next).toContain('my-proj.example-sub.workers.dev/admin*');
    expect(next).toContain('my-proj.example-sub.workers.dev/api/admin/*');
    expect(next).toContain('Service Auth');
    expect(next).toContain('Service Token');
    expect(next).toContain('ダッシュボードの表記は、変わることがあります');
    expect(next).toContain('OSHIETE_HOST_ACCESS_CLIENT_SECRET');
  });

  it('2 回目は、フラグも一覧もなしで通る（vars・設定済みの目印から）。ファイルは、変わらない', async () => {
    const { root, file } = await accessDeploy();
    const before = fs.readFileSync(file, 'utf8');
    ws.host.runner.calls.length = 0;
    const r = await run(root, ['host', 'deploy']);
    expect(r.code).toBe(0);
    expect(r.get('auth')).toBe('access');
    expect(ws.host.runner.calls.map((c) => c.args.slice(2, 4).join(' '))).toEqual(['d1 execute', 'deploy']);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(hostJson(root).auth).toBe('access');
  });

  it('利用者の vars・コメントは、そのまま。すでにある OSHIETE_AUTH は、その場で差し替える', async () => {
    const { root, file } = await initialized();
    fs.writeFileSync(
      file,
      OLD_WRANGLER.replace('"vars": { "MINE": "keep" },', '"vars": { "MINE": "keep", "OSHIETE_AUTH": "basic" },'),
    );
    const r = await run(root, ['host', 'deploy', ...ACCESS_FLAGS, '--admins-file', writeAdmins(root)]);
    expect(r.code).toBe(0);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('// 自分のメモ');
    expect(text).toContain('// 利用者の項目');
    expect(text).toContain('"MINE": "keep"');
    expect(text.match(/OSHIETE_AUTH/g)).toHaveLength(1);
    expect(varsOf(file)).toEqual({
      MINE: 'keep',
      OSHIETE_AUTH: 'access',
      OSHIETE_ACCESS_TEAM: TEAM,
      OSHIETE_ACCESS_AUD: AUD,
    });
    expect(r.get('warnings')).toEqual([]);
  });

  function writeAdmins(root: string, text = ADMINS): string {
    const file = path.join(root, 'admins.txt');
    fs.writeFileSync(file, text);
    return file;
  }

  it('--dry-run は、書く予定の vars を出す（wrangler.jsonc・host.json は、そのまま。実行しない。標準入力の値は出ない）', async () => {
    const { root, file } = await initialized();
    fs.writeFileSync(file, OLD_WRANGLER);
    const r = await run(root, ['host', 'deploy', ...ACCESS_FLAGS, '--admins-file', writeAdmins(root), '--dry-run']);
    expect(r.code).toBe(0);
    expect(r.get('dryRun')).toBe(true);
    expect(r.get('auth')).toBe('access');
    const notes = (r.get('notes') as string[]).join('\n');
    expect(notes).toContain('次を書く予定です');
    for (const w of ['OSHIETE_AUTH="access"', `OSHIETE_ACCESS_TEAM="${TEAM}"`, `OSHIETE_ACCESS_AUD="${AUD}"`])
      expect(notes).toContain(w);
    expect(
      (r.get('commands') as string[]).some((c) => c.includes('secret put OSHIETE_ADMINS') && c.includes('伏せて')),
    ).toBe(true);
    expect(everything(r)).not.toContain('Me@Example.com');
    expect(everything(r)).not.toContain(ACCESS_CLIENT_ID);
    expect(ws.host.runner.calls).toHaveLength(0);
    expect(fs.readFileSync(file, 'utf8')).toBe(OLD_WRANGLER);
    expect(fs.existsSync(path.join(root, '.oshiete', 'host.json'))).toBe(false);
  });

  it('管理者の一覧は、環境変数 OSHIETE_ADMINS からも渡せる', async () => {
    const { root } = await initialized();
    ws.host.vars.OSHIETE_ADMINS = 'ops@example.com';
    const r = await run(root, ['host', 'deploy', ...ACCESS_FLAGS]);
    expect(r.code).toBe(0);
    expect(ws.host.runner.calls.find((c) => c.args.includes('OSHIETE_ADMINS'))?.stdin).toBe('ops@example.com');
  });

  it('AUD が、まだないとき：チーム名だけ書き、警告する（管理者の経路は、AUD を渡すまで 503）', async () => {
    const { root, file } = await initialized();
    const r = await run(root, [
      'host',
      'deploy',
      '--auth',
      'access',
      '--access-team',
      'MyTeam',
      '--admins-file',
      writeAdmins(root),
    ]);
    expect(r.code).toBe(0);
    expect(varsOf(file)).toEqual({ OSHIETE_AUTH: 'access', OSHIETE_ACCESS_TEAM: 'myteam' });
    expect((r.get('warnings') as string[]).join('\n')).toContain('AUD');
  });

  describe('検査（何も書かない・実行しない）', () => {
    async function untouched(argv: readonly string[], adminsText = ADMINS): Promise<Run> {
      const { root, file } = await initialized();
      fs.writeFileSync(file, OLD_WRANGLER);
      const r = await run(root, ['host', 'deploy', '--admins-file', writeAdmins(root, adminsText), ...argv]);
      expect(r.code).toBe(1);
      expect(fs.readFileSync(file, 'utf8')).toBe(OLD_WRANGLER); // ROOM の補完も、まだ書かない
      expect(ws.host.runner.calls).toHaveLength(0);
      expect(fs.existsSync(path.join(root, '.oshiete', 'host.json'))).toBe(false);
      return r;
    }

    it.each([
      [
        'ドメイン',
        ['--auth', 'access', '--access-team', 'myteam.cloudflareaccess.com', '--access-aud', AUD],
        'チーム名だけ',
      ],
      [
        '不正な文字',
        ['--auth', 'access', '--access-team', '-bad_team', '--access-aud', AUD],
        '--access-team が使えません',
      ],
      ['team なし', ['--auth', 'access', '--access-aud', AUD], '--access-team'],
      ['AUD が短い', ['--auth', 'access', '--access-team', TEAM, '--access-aud', 'abc123'], 'AUD'],
      ['AUD が 16 進でない', ['--auth', 'access', '--access-team', TEAM, '--access-aud', 'z'.repeat(40)], 'AUD'],
      ['未知の方式', ['--auth', 'oauth'], '--auth は、basic か access'],
    ])('%s', async (_name, argv, word) => {
      const r = await untouched(argv);
      expect(errorsOf(r)).toContain(word);
    });

    it('basic のまま --access-team を付けると、断る', async () => {
      const r = await untouched(['--access-team', TEAM], 'admin:pw-xyz-1');
      expect(errorsOf(r)).toContain('--auth access');
    });

    it('ユーザー名:パスワード の行は、断る（中身は出さない）。形の違う行も、行番号だけで知らせる', async () => {
      const r = await untouched([...ACCESS_FLAGS], `me@example.com\nadmin:pw-secret-9\nnot an email\ntoken:bad id\n`);
      const errors = errorsOf(r);
      expect(errors).toContain('2 行目は、Basic 認証の形');
      expect(errors).toContain('3 行目');
      expect(errors).toContain('4 行目');
      expect(everything(r)).not.toContain('pw-secret-9');
      expect(everything(r)).not.toContain('not an email');
    });

    it('一覧が空なら、断る', async () => {
      const r = await untouched([...ACCESS_FLAGS], '\n\n');
      expect(errorsOf(r)).toContain('1 人もいません');
    });
  });

  it('方式を切り替えるときは、管理者の一覧を渡し直させる。basic に戻すと、vars・host.json が basic になる', async () => {
    const { root, file } = await accessDeploy();
    const back = await run(root, ['host', 'deploy', '--auth', 'basic']);
    expect(back.code).toBe(1);
    expect(errorsOf(back)).toContain('切り替える');
    expect(varsOf(file).OSHIETE_AUTH).toBe('access');

    ws.host.vars.OSHIETE_ADMINS = `${ADMIN_USER}:pw-basic-1`;
    ws.host.runner.calls.length = 0;
    const r = await run(root, ['host', 'deploy', '--auth', 'basic']);
    expect(r.code).toBe(0);
    expect(varsOf(file).OSHIETE_AUTH).toBe('basic');
    expect(hostJson(root).auth).toBe('basic');
    expect(ws.host.runner.calls.find((c) => c.args.includes('OSHIETE_ADMINS'))?.stdin).toBe(`${ADMIN_USER}:pw-basic-1`);
    // 3 回目：フラグなしでも、basic のまま
    ws.host.runner.calls.length = 0;
    ws.host.vars.OSHIETE_ADMINS = undefined;
    expect((await run(root, ['host', 'deploy'])).code).toBe(0);
    expect(varsOf(file).OSHIETE_AUTH).toBe('basic');
  });

  describe('basic（既定）は、これまでどおり', () => {
    it('--auth なしでは、vars も host.json の auth も、書かない（利用者の vars は、そのまま）', async () => {
      const { root, file } = await initialized();
      fs.writeFileSync(file, OLD_WRANGLER);
      ws.host.vars.OSHIETE_ADMINS = `${ADMIN_USER}:pw-1`;
      const r = await run(root, ['host', 'deploy']);
      expect(r.code).toBe(0);
      expect(r.get('auth')).toBe('basic');
      expect(r.get('next')).toBeUndefined();
      expect(fs.readFileSync(file, 'utf8')).toContain('"vars": { "MINE": "keep" }');
      expect(fs.readFileSync(file, 'utf8')).not.toContain('OSHIETE_AUTH');
      expect(hostJson(root)).toEqual({
        url: ws.host.runner.workersUrl,
        user: ADMIN_USER,
        adminsSet: true,
        sessionSecretSet: true,
      });
    });

    it('--auth basic は、OSHIETE_AUTH を basic と書く（あれば、そのまま。2 回目は、何も変えない）', async () => {
      const { root, file } = await initialized();
      ws.host.vars.OSHIETE_ADMINS = `${ADMIN_USER}:pw-1`;
      expect((await run(root, ['host', 'deploy', '--auth', 'basic'])).code).toBe(0);
      expect(varsOf(file)).toEqual({ OSHIETE_AUTH: 'basic' });
      expect(hostJson(root).auth).toBe('basic');
      const text = fs.readFileSync(file, 'utf8');
      await run(root, ['host', 'deploy', '--auth', 'basic']);
      expect(fs.readFileSync(file, 'utf8')).toBe(text);
    });

    it('basic の一覧の形は、そのまま検査する（メールアドレスだけの行は、ユーザー名:パスワード の形ではない）', async () => {
      const { root } = await initialized();
      ws.host.vars.OSHIETE_ADMINS = 'me@example.com';
      const r = await run(root, ['host', 'deploy']);
      expect(r.code).toBe(1);
      expect(errorsOf(r)).toContain('ユーザー名:パスワード');
    });
  });
});

describe('管理者のクライアント（access）', () => {
  /** access のプロジェクト：host.json は {url, auth:"access"}。偽のホストも、Access のサービストークンだけを受ける */
  function accessProject(): string {
    const root = ws.work();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, auth: 'access' });
    ws.host.api.auth = 'access';
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_ID = ACCESS_CLIENT_ID;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_SECRET = ACCESS_CLIENT_SECRET;
    return root;
  }

  it('サービストークンのヘッダーを付け、Basic は付けない。ユーザー名・パスワードは、いらない。秘密は、出力にも設定にも出ない', async () => {
    const root = accessProject();
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(0);
    const req = ws.host.api.requests[0];
    expect(req?.headers['cf-access-client-id']).toBe(ACCESS_CLIENT_ID);
    expect(req?.headers['cf-access-client-secret']).toBe(ACCESS_CLIENT_SECRET);
    expect(req?.headers.authorization).toBeUndefined();
    expect(req?.headers['x-requested-with']).toBe('oshiete');
    expect(everything(r)).not.toContain(ACCESS_CLIENT_SECRET);
    expect(fs.readFileSync(path.join(root, '.oshiete', 'host.json'), 'utf8')).not.toContain(ACCESS_CLIENT_SECRET);
  });

  it('status・publish・pull・export・close・hide・open・password が、access でも動く', async () => {
    const root = accessProject();
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    const id = 'demo-survey';
    const argvs: readonly (readonly string[])[] = [
      ['host', 'publish', file, '--share', 'distribute'],
      ['host', 'status'],
      ['host', 'status', id],
      ['host', 'pull', id, '--out', path.join(root, 'answers')],
      ['host', 'export', id, '-o', path.join(root, 'out.json')],
      ['host', 'export', id, '--html', '-o', path.join(root, 'out.html')],
      ['host', 'close', id],
      ['host', 'hide', id],
      ['host', 'open', id, '--deadline', 'none'],
      ['host', 'password', id, '--no-password'],
    ];
    for (const argv of argvs) {
      const r = await run(root, argv);
      expect(r.code, `${argv.join(' ')}: ${everything(r)}`).toBe(0);
      expect(everything(r)).not.toContain(ACCESS_CLIENT_SECRET);
    }
    expect(ws.host.api.requests.length).toBeGreaterThanOrEqual(argvs.length);
    for (const req of ws.host.api.requests) {
      expect(req.headers['cf-access-client-id']).toBe(ACCESS_CLIENT_ID);
      expect(req.headers.authorization).toBeUndefined();
    }
  });

  it('環境変数がないと、足りないものを日本語で知らせる（通信しない）', async () => {
    const root = accessProject();
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_SECRET = undefined;
    const one = await run(root, ['host', 'status']);
    expect(one.code).toBe(1);
    expect(errorsOf(one)).toContain('OSHIETE_HOST_ACCESS_CLIENT_SECRET');
    expect(errorsOf(one)).not.toContain('OSHIETE_HOST_ACCESS_CLIENT_ID・');
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_ID = '  ';
    const both = await run(root, ['host', 'status']);
    expect(errorsOf(both)).toContain('OSHIETE_HOST_ACCESS_CLIENT_ID・OSHIETE_HOST_ACCESS_CLIENT_SECRET');
    expect(errorsOf(both)).not.toContain('OSHIETE_HOST_PASSWORD');
    expect(ws.host.api.requests).toHaveLength(0);
  });

  it('--auth は、host.json を上書きする（basic の設定を access で／access の設定を basic で）', async () => {
    const root = accessProject();
    const asBasic = await run(root, ['host', 'status', '--auth', 'basic']);
    expect(asBasic.code).toBe(1);
    expect(errorsOf(asBasic)).toContain('ユーザー名');
    expect(ws.host.api.requests).toHaveLength(0);

    const other = ws.work();
    writeJson(path.join(other, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    const r = await run(other, ['host', 'status', '--auth', 'access']);
    expect(r.code).toBe(0);
    expect(ws.host.api.requests[0]?.headers['cf-access-client-id']).toBe(ACCESS_CLIENT_ID);
    expect(ws.host.api.requests[0]?.headers.authorization).toBeUndefined();
    expect((await run(other, ['host', 'status', '--auth', 'x'])).code).toBe(1);
  });

  it.each([
    [401, 'Access の認証に失敗'],
    [403, '管理者として認められません'],
    [302, 'Access のログイン画面'],
  ])('HTTP %i は、サービストークンの確かめ方を案内する（値は出さない）', async (status, word) => {
    const root = accessProject();
    ws.host.api.override = () =>
      new Response('x', {
        status,
        headers: status === 302 ? { location: 'https://myteam.cloudflareaccess.com/' } : {},
      });
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain(word);
    expect(errorsOf(r)).toContain('OSHIETE_HOST_ACCESS_CLIENT_ID');
    expect(errorsOf(r)).not.toContain('OSHIETE_HOST_PASSWORD');
    expect(everything(r)).not.toContain(ACCESS_CLIENT_SECRET);
  });

  it('Basic のままの設定（auth なしの古い host.json）は、これまでどおり Basic で入る', async () => {
    const root = ws.work();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(0);
    const req = ws.host.api.requests[0];
    expect(req?.headers.authorization).toBe(
      `Basic ${Buffer.from(`${ADMIN_USER}:${ADMIN_PASSWORD}`).toString('base64')}`,
    );
    expect(req?.headers['cf-access-client-id']).toBeUndefined();
  });

  it('host.json の auth が、basic でも access でもないと、断る', async () => {
    const root = ws.work();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, auth: 'oauth' });
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('host.json');
  });
});

describe('host dev と access', () => {
  async function dev(
    env: Record<string, string>,
  ): Promise<{ r: Run; opts: (typeof ws.host.dev.started)[number] | undefined }> {
    Object.assign(ws.host.vars, env);
    const root = ws.work();
    const pending = run(root, ['host', 'dev', '--port', '9921']);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const opts = ws.host.dev.started[0];
    ws.host.interrupt();
    return { r: await pending, opts };
  }

  it('OSHIETE_AUTH・OSHIETE_ACCESS_*・JWKS のファイルを、そのまま渡す。管理者の一覧は、access の形で検査する', async () => {
    const { r, opts } = await dev({
      OSHIETE_AUTH: 'access',
      OSHIETE_ACCESS_TEAM: 'Dev-Team',
      OSHIETE_ACCESS_AUD: 'not-checked-here',
      OSHIETE_ACCESS_JWKS_FILE: '/tmp/jwks.json',
      OSHIETE_ADMINS: `me@example.com\ntoken:${ACCESS_CLIENT_ID}`,
    });
    expect(r.code).toBe(0);
    expect(opts).toMatchObject({
      auth: 'access',
      accessTeam: 'Dev-Team',
      accessAud: 'not-checked-here',
      accessJwksFile: '/tmp/jwks.json',
      admins: `me@example.com\ntoken:${ACCESS_CLIENT_ID}`,
    });
  });

  it('access で、user:password の一覧は断る。basic（既定）は、これまでどおり', async () => {
    Object.assign(ws.host.vars, { OSHIETE_AUTH: 'access', OSHIETE_ADMINS: 'admin:pw-1' });
    const bad = await run(ws.work(), ['host', 'dev']);
    expect(bad.code).toBe(1);
    expect(errorsOf(bad)).toContain('Basic 認証の形');
    expect(everything(bad)).not.toContain('pw-1');
    expect(ws.host.dev.started).toHaveLength(0);

    ws.host.vars.OSHIETE_AUTH = 'nope';
    expect((await run(ws.work(), ['host', 'dev'])).code).toBe(1);
  });
});

describe('ヘルプ（access）', () => {
  it('deploy は --auth・--access-team・--access-aud を、接続するコマンドは --auth と、サービストークンの環境変数を、説明する', async () => {
    const deploy = await ws.run(['host', 'deploy', '--help']);
    for (const w of ['--auth <basic|access>', '--access-team', '--access-aud', 'メールアドレス', 'token:'])
      expect(deploy.stdout).toContain(w);
    const status = await ws.run(['host', 'status', '--help']);
    expect(status.stdout).toContain('OSHIETE_HOST_ACCESS_CLIENT_ID');
    expect(status.stdout).toContain('--auth');
    const dev = await ws.run(['host', 'dev', '--help']);
    expect(dev.stdout).toContain('OSHIETE_ACCESS_JWKS_FILE');
  });
});

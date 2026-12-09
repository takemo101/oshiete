// CLI（ホスト型）：host init・deploy・dev・publish・status・pull・close・hide・open・password。
// 管理者 API・wrangler は、偽物（test/support/host-fakes.ts）。実際の Cloudflare・ネットワークには触らない。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answersOf, fullAnswers } from '../support/answers';
import { demoSurvey, type MutableSurvey, questionAt } from '../support/demo-survey';
import { ADMIN_PASSWORD, ADMIN_USER, OLD_WRANGLER } from '../support/host-fakes';
import { PNG, PNG_URI } from '../support/images';
import { at, type Run, type Workspace, workspace, writeJson } from './helpers';

let ws: Workspace;
beforeEach(() => {
  ws = workspace();
});
afterEach(async () => {
  await ws.cleanup();
});

const ID = 'demo-survey';
const URL_BASE = 'https://survey.example.workers.dev';

/** プロジェクトのディレクトリ（`.oshiete/host.json` に、接続先を書いておく） */
function project(config: Record<string, unknown> = { url: URL_BASE, user: ADMIN_USER }): string {
  const root = ws.work();
  writeJson(path.join(root, '.oshiete', 'host.json'), config);
  return root;
}

const run = (root: string, argv: readonly string[], opts: { input?: string } = {}): Promise<Run> =>
  ws.run([...argv, '--root', root], { cwd: root, ...opts });

/** 偽のホストに、アンケートを 1 つ公開しておく */
async function published(root: string, survey: MutableSurvey = demoSurvey()): Promise<void> {
  const file = writeJson(path.join(root, 'survey.json'), survey);
  const r = await run(root, ['host', 'publish', file, '--share', 'distribute']);
  expect(r.code).toBe(0);
}

/** 偽のホストが、最後に受けた要求の本文 */
const lastBody = (): Record<string, unknown> => {
  const body = ws.host.api.requests.at(-1)?.body;
  return typeof body === 'object' && body !== null ? Object.fromEntries(Object.entries(body)) : {};
};

const everything = (r: Run): string => `${r.stdout}${r.stderr}`;

describe('接続の設定とパスワード', () => {
  it('パスワードの環境変数がないと、日本語で断る（通信しない）', async () => {
    const root = project();
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined;
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[]).join('\n')).toContain('OSHIETE_HOST_PASSWORD');
    expect(ws.host.api.requests).toHaveLength(0);
  });

  it('URL・ユーザーがないと、どちらも知らせる。--url・--user が、設定を上書きする', async () => {
    const root = ws.work();
    const r = await run(root, ['host', 'status']);
    const errors = (r.get('errors') as string[]).join('\n');
    expect(errors).toContain('URL');
    expect(errors).toContain('ユーザー名');
    const ok = await run(root, ['host', 'status', '--url', `${URL_BASE}/`, '--user', ADMIN_USER]);
    expect(ok.code).toBe(0);
    expect(ws.host.api.requests[0]?.url).toBe(`${URL_BASE}/api/admin/surveys`);
  });

  it('Basic 認証と X-Requested-With を付け、パスワードは、出力にも設定ファイルにも出ない', async () => {
    const root = project();
    await published(root);
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(0);
    const req = ws.host.api.requests.at(-1);
    expect(req?.headers.authorization).toBe(
      `Basic ${Buffer.from(`${ADMIN_USER}:${ADMIN_PASSWORD}`).toString('base64')}`,
    );
    expect(req?.headers['x-requested-with']).toBe('oshiete');
    expect(everything(r)).not.toContain(ADMIN_PASSWORD);
    expect(fs.readFileSync(path.join(root, '.oshiete', 'host.json'), 'utf8')).not.toContain(ADMIN_PASSWORD);
  });

  it('https でない URL（手元のホストを除く）は、パスワードを送る前に断る', async () => {
    const root = project({ url: 'http://example.com', user: ADMIN_USER });
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[]).join('\n')).toContain('https://');
    expect(ws.host.api.requests).toHaveLength(0);
    const local = await run(root, ['host', 'status', '--url', 'http://127.0.0.1:8787']);
    expect(local.code).toBe(0);
  });

  it('壊れた設定は、上書きせずに、断る', async () => {
    const root = ws.work();
    fs.mkdirSync(path.join(root, '.oshiete'), { recursive: true });
    fs.writeFileSync(path.join(root, '.oshiete', 'host.json'), '{"url": 3}');
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[]).join('\n')).toContain('host.json');
  });

  it.each([
    [401, '認証に失敗'],
    [429, 'リクエストが多すぎ'],
    [503, 'サーバーのエラー'],
  ])('HTTP %i を、日本語の失敗にする', async (status, word) => {
    const root = project();
    ws.host.api.override = () => new Response('x', { status });
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[]).join('\n')).toContain(word);
  });

  it('401 の文は、パスワードの環境変数とユーザー名を案内し、値は出さない', async () => {
    const root = project();
    ws.host.vars.OSHIETE_HOST_PASSWORD = 'wrong-password-xyz';
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[]).join('\n')).toContain('OSHIETE_HOST_PASSWORD');
    expect(everything(r)).not.toContain('wrong-password-xyz');
  });

  it('接続できないときは、理由つきで断る', async () => {
    const root = project();
    ws.host.api.override = () => new Error('getaddrinfo ENOTFOUND');
    const r = await run(root, ['host', 'status']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[]).join('\n')).toContain('ENOTFOUND');
  });
});

describe('host init', () => {
  it('oshiete-host/ を作る（Worker・スキーマ・public/・wrangler.jsonc・.gitignore）。名前は、ディレクトリ名から', async () => {
    const root = path.join(ws.work(), 'My Project_X!');
    fs.mkdirSync(root);
    const r = await run(root, ['host', 'init']);
    expect(r.code).toBe(0);
    const dir = path.join(root, 'oshiete-host');
    expect(r.get('name')).toBe('my-project-x');
    for (const f of [
      'worker.js',
      'schema.sql',
      'public/app.html',
      'public/admin.js',
      'public/mermaid.min.js',
      '.gitignore',
    ])
      expect(fs.existsSync(path.join(dir, f)), f).toBe(true);
    const wrangler = fs.readFileSync(path.join(dir, 'wrangler.jsonc'), 'utf8');
    expect(wrangler).toContain('"name": "my-project-x"');
    expect(wrangler).toContain('"database_name": "my-project-x-db"');
    expect(wrangler).not.toContain('__WORKER_NAME__');
    expect(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8')).toBe('.wrangler/\nnode_modules/\n');
    expect((r.get('next') as string[]).join('\n')).toContain('oshiete host deploy');
  });

  it('--name を使う。使えない名前は、断る', async () => {
    const root = ws.work();
    expect((await run(root, ['host', 'init', '--name', 'Bad_Name'])).code).toBe(1);
    expect(fs.existsSync(path.join(root, 'oshiete-host'))).toBe(false);
    const r = await run(root, ['host', 'init', '--name', 'hearing', '--dir', 'infra/host']);
    expect(r.code).toBe(0);
    expect(fs.readFileSync(path.join(root, 'infra/host/wrangler.jsonc'), 'utf8')).toContain('"name": "hearing"');
  });

  it('すでにあれば、上書きしない。--force は、部品だけを更新し、wrangler.jsonc（database_id）は残す', async () => {
    const root = ws.work();
    await run(root, ['host', 'init']);
    const dir = path.join(root, 'oshiete-host');
    fs.writeFileSync(path.join(dir, 'worker.js'), '// 手で変えた\n');
    const refused = await run(root, ['host', 'init']);
    expect(refused.code).toBe(1);
    expect(fs.readFileSync(path.join(dir, 'worker.js'), 'utf8')).toBe('// 手で変えた\n');

    const wranglerPath = path.join(dir, 'wrangler.jsonc');
    const edited = fs.readFileSync(wranglerPath, 'utf8').replace('"database_id": ""', '"database_id": "keep-me"');
    fs.writeFileSync(wranglerPath, edited);
    const forced = await run(root, ['host', 'init', '--force', '--name', 'other']);
    expect(forced.code).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'worker.js'), 'utf8')).toBe('// worker\n');
    expect(fs.readFileSync(wranglerPath, 'utf8')).toBe(edited);
    expect(forced.get('kept')).toEqual(['wrangler.jsonc', '.gitignore']);
  });

  it('部品（host/）がなければ、日本語で断る', async () => {
    fs.rmSync(path.join(ws.dir, 'host'), { recursive: true });
    const r = await ws.run(['host', 'init'], { cwd: ws.work() });
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[])[0]).toContain('ホスト型の部品がありません');
  });
});

describe('host deploy', () => {
  const ADMINS = `${ADMIN_USER}:pw-secret-1\nsuper:sha256=${'a'.repeat(64)}`;

  async function initialized(): Promise<{ root: string; dir: string }> {
    const root = ws.work();
    await run(root, ['host', 'init', '--name', 'my-proj']);
    return { root, dir: path.join(root, 'oshiete-host') };
  }

  it('init していなければ、断る', async () => {
    const r = await run(ws.work(), ['host', 'deploy']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[])[0]).toContain('host init');
  });

  it('wrangler を、順に、引数の配列で動かす。シークレットは標準入力で渡し、引数・出力・設定に出さない', async () => {
    const { root, dir } = await initialized();
    ws.host.vars.OSHIETE_ADMINS = ADMINS;
    const r = await run(root, ['host', 'deploy']);
    expect(r.code).toBe(0);
    const calls = ws.host.runner.calls;
    expect(calls.map((c) => c.args.slice(2).join(' '))).toEqual([
      'd1 create my-proj-db',
      'd1 execute my-proj-db --remote --file schema.sql',
      'secret put OSHIETE_ADMINS',
      'secret put OSHIETE_SESSION_SECRET',
      'deploy',
    ]);
    for (const c of calls) {
      expect(c.command).toBe('npx');
      expect(c.args.slice(0, 2)).toEqual(['--yes', 'wrangler']);
      expect(c.cwd).toBe(dir);
    }
    expect(calls[2]?.stdin).toBe(ADMINS);
    expect(calls[3]?.stdin).toBe('ab'.repeat(32));
    expect(calls.filter((c) => c.stdin === undefined)).toHaveLength(3);
    const argv = calls.flatMap((c) => c.args).join(' ');
    expect(argv).not.toContain('pw-secret-1');
    expect(argv).not.toContain('ab'.repeat(32));

    // database_id が wrangler.jsonc へ。url・目印・最初の管理者が host.json へ（秘密は、書かない）
    expect(fs.readFileSync(path.join(dir, 'wrangler.jsonc'), 'utf8')).toContain(
      `"database_id": "${ws.host.runner.databaseId}"`,
    );
    const config = fs.readFileSync(path.join(root, '.oshiete', 'host.json'), 'utf8');
    expect(JSON.parse(config)).toEqual({
      url: ws.host.runner.workersUrl,
      user: ADMIN_USER,
      adminsSet: true,
      sessionSecretSet: true,
    });
    for (const text of [config, everything(r)]) {
      expect(text).not.toContain('pw-secret-1');
      expect(text).not.toContain('ab'.repeat(32));
    }
    expect(r.get('url')).toBe(ws.host.runner.workersUrl);
  });

  it('2 回目は、D1・シークレットを、やり直さない（設定済みの目印）。管理者を、渡さなくてよい', async () => {
    const { root } = await initialized();
    ws.host.vars.OSHIETE_ADMINS = ADMINS;
    await run(root, ['host', 'deploy']);
    ws.host.runner.calls.length = 0;
    ws.host.vars.OSHIETE_ADMINS = undefined;
    const r = await run(root, ['host', 'deploy']);
    expect(r.code).toBe(0);
    expect(ws.host.runner.calls.map((c) => c.args.slice(2, 4).join(' '))).toEqual(['d1 execute', 'deploy']);
  });

  it('--admins-file から読む（環境変数より優先）。形が違えば、中身を出さずに断る', async () => {
    const { root } = await initialized();
    ws.host.vars.OSHIETE_ADMINS = 'env-user:env-pw';
    fs.writeFileSync(path.join(root, 'admins.txt'), 'broken-line-with-secret-xyz\n');
    const bad = await run(root, ['host', 'deploy', '--admins-file', 'admins.txt']);
    expect(bad.code).toBe(1);
    expect(everything(bad)).not.toContain('broken-line-with-secret-xyz');
    expect(ws.host.runner.calls).toHaveLength(0);

    fs.writeFileSync(path.join(root, 'admins.txt'), 'file-user:file-pw\n');
    const r = await run(root, ['host', 'deploy', '--admins-file', 'admins.txt']);
    expect(r.code).toBe(0);
    expect(ws.host.runner.calls.find((c) => c.args.includes('OSHIETE_ADMINS'))?.stdin).toBe('file-user:file-pw');
  });

  it('管理者の一覧がなく、初回なら、断る（何も実行しない）', async () => {
    const { root } = await initialized();
    const r = await run(root, ['host', 'deploy']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[])[0]).toContain('OSHIETE_ADMINS');
    expect(ws.host.runner.calls).toHaveLength(0);
  });

  it('--dry-run は、コマンドだけを出す（秘密は、伏せる。何も実行・保存しない）', async () => {
    const { root, dir } = await initialized();
    ws.host.vars.OSHIETE_ADMINS = ADMINS;
    const before = fs.readFileSync(path.join(dir, 'wrangler.jsonc'), 'utf8');
    const r = await run(root, ['host', 'deploy', '--dry-run']);
    expect(r.code).toBe(0);
    expect(r.get('dryRun')).toBe(true);
    const commands = r.get('commands') as string[];
    expect(commands[0]).toBe('npx --yes wrangler d1 create my-proj-db');
    expect(commands.some((c) => c.includes('secret put OSHIETE_ADMINS') && c.includes('伏せて'))).toBe(true);
    expect(everything(r)).not.toContain('pw-secret-1');
    expect(everything(r)).not.toContain('ab'.repeat(32));
    expect(ws.host.runner.calls).toHaveLength(0);
    expect(fs.readFileSync(path.join(dir, 'wrangler.jsonc'), 'utf8')).toBe(before);
    expect(fs.existsSync(path.join(root, '.oshiete', 'host.json'))).toBe(false);
  });

  it('wrangler が失敗したら、そこで止める。出力に、秘密が混ざっていても、伏せる', async () => {
    const { root } = await initialized();
    ws.host.vars.OSHIETE_ADMINS = ADMINS;
    ws.host.runner.script = (req) =>
      req.args.includes('OSHIETE_ADMINS')
        ? { code: 1, stdout: '', stderr: `X [ERROR] bad value pw-secret-1 in ${req.stdin?.split('\n')[0]}` }
        : undefined;
    const r = await run(root, ['host', 'deploy']);
    expect(r.code).toBe(1);
    expect(r.get('done')).toEqual(['D1 を作る', 'スキーマを適用する']);
    expect(everything(r)).not.toContain('pw-secret-1');
    expect(ws.host.runner.calls.some((c) => c.args[2] === 'deploy')).toBe(false);
    // 途中で止まっても、作った D1 は、記録されている（やり直しで、作り直さない）
    expect(fs.readFileSync(path.join(root, 'oshiete-host', 'wrangler.jsonc'), 'utf8')).toContain(
      ws.host.runner.databaseId,
    );
  });

  describe('古い wrangler.jsonc（ROOM なし）', () => {
    const ROOM_NOTE = '共同回答の部屋（Durable Object ROOM）の設定を';

    async function oldProject(): Promise<{ root: string; file: string }> {
      const { root, dir } = await initialized();
      const file = path.join(dir, 'wrangler.jsonc');
      fs.writeFileSync(file, OLD_WRANGLER);
      ws.host.vars.OSHIETE_ADMINS = ADMINS;
      return { root, file };
    }

    it('足りない設定を足す。利用者の項目・コメント・database_id は、そのまま。2 回目は、何も足さない', async () => {
      const { root, file } = await oldProject();
      const r = await run(root, ['host', 'deploy']);
      expect(r.code).toBe(0);
      expect((r.get('notes') as string[]).join('\n')).toContain(`${ROOM_NOTE}足しました`);
      expect(r.get('warnings')).toEqual([]);
      const text = fs.readFileSync(file, 'utf8');
      expect(text).toContain('// 自分のメモ');
      expect(text).toContain('// 利用者の項目');
      expect(text).toContain('"vars": { "MINE": "keep" }');
      expect(text).toContain('"database_id": "already-set"');
      expect(text).toMatch(/"name": "ROOM",\s+"class_name": "RoomDurableObject"/);
      expect(text).toMatch(/"tag": "v1",\s+"new_sqlite_classes": \[\s+"RoomDurableObject"/);
      // D1 は、済み（database_id がある）ので、作らない
      expect(ws.host.runner.calls.map((c) => c.args[2])).not.toContain('d1 create');

      const again = await run(root, ['host', 'deploy']);
      expect(fs.readFileSync(file, 'utf8')).toBe(text);
      expect((again.get('notes') as string[]).join('\n')).not.toContain(ROOM_NOTE);
    });

    it('--dry-run は、足す予定を出すだけで、書かない', async () => {
      const { root, file } = await oldProject();
      const r = await run(root, ['host', 'deploy', '--dry-run']);
      expect(r.code).toBe(0);
      expect((r.get('notes') as string[]).join('\n')).toContain(`${ROOM_NOTE}足す予定です`);
      expect(fs.readFileSync(file, 'utf8')).toBe(OLD_WRANGLER);
    });

    it('利用者が自分の durable_objects・migrations を持つときは、足して、コメントが消えると警告する', async () => {
      const { root, file } = await oldProject();
      fs.writeFileSync(
        file,
        `// メモ
{
  "name": "my-proj",
  "durable_objects": { "bindings": [{ "name": "MINE", "class_name": "Mine" }] },
  "migrations": [{ "tag": "v1", "new_classes": ["Mine"] }],
  "d1_databases": [{ "binding": "DB", "database_name": "my-proj-db", "database_id": "already-set" }]
}
`,
      );
      const r = await run(root, ['host', 'deploy']);
      expect(r.code).toBe(0);
      expect((r.get('warnings') as string[]).join('\n')).toContain('コメントが消えました');
      const config = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        durable_objects: { bindings: { name: string }[] };
        migrations: { tag: string }[];
      };
      expect(config.durable_objects.bindings.map((b) => b.name)).toEqual(['MINE', 'ROOM']);
      expect(config.migrations.map((m) => m.tag)).toEqual(['v1', 'room-2']);
    });

    it('init --force も、残した wrangler.jsonc に足す（利用者の項目は、そのまま）', async () => {
      const { root, file } = await oldProject();
      const r = await run(root, ['host', 'init', '--force']);
      expect(r.code).toBe(0);
      expect((r.get('notes') as string[]).join('\n')).toContain(`${ROOM_NOTE}足しました`);
      const text = fs.readFileSync(file, 'utf8');
      expect(text).toContain('"MINE": "keep"');
      expect(text).toContain('RoomDurableObject');
      const again = await run(root, ['host', 'init', '--force']);
      expect(again.get('notes')).toEqual([]);
      expect(fs.readFileSync(file, 'utf8')).toBe(text);
    });
  });

  it('URL を読み取れなかったときは、警告を出す（デプロイは、成功）', async () => {
    const { root } = await initialized();
    ws.host.vars.OSHIETE_ADMINS = ADMINS;
    ws.host.runner.workersUrl = 'custom domain only';
    const r = await run(root, ['host', 'deploy']);
    expect(r.code).toBe(0);
    expect((r.get('warnings') as string[])[0]).toContain('URL');
  });
});

describe('host dev', () => {
  it('手元のホストを起こし、1 行の JSON で URL を出し、Ctrl-C で閉じる', async () => {
    const root = ws.work();
    ws.host.vars.OSHIETE_ADMINS = `${ADMIN_USER}:pw-dev-1`;
    const lines: string[] = [];
    const running = run(root, ['host', 'dev', '--port', '9911']);
    const withLines = ws.run(['host', 'dev', '--port', '9912', '--root', root], { cwd: root, lines });
    await new Promise((r) => setTimeout(r, 50));
    expect(ws.host.dev.started.map((s) => s.port).sort()).toEqual([9911, 9912]);
    ws.host.interrupt();
    const [a, b] = await Promise.all([running, withLines]);
    expect(a.code).toBe(0);
    expect(a.stdout).toBe('');
    expect(b.stdout).toBe('');
    expect(ws.host.dev.closed).toBe(2);
    const first = ws.host.dev.started.find((s) => s.port === 9912);
    expect(first?.dir).toBe(path.join(root, '.oshiete', 'host-dev'));
    expect(first?.admins).toBe(`${ADMIN_USER}:pw-dev-1`);
    expect(first?.publicDir).toBe(path.join(ws.dir, 'host', 'public'));
    const info = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(info).toMatchObject({ ok: true, url: 'http://127.0.0.1:9912', adminUrl: 'http://127.0.0.1:9912/admin' });
    expect(lines[0]).not.toContain('pw-dev-1');
  });

  it('管理者がない・ポートが変なときは、断る', async () => {
    const root = ws.work();
    expect((await run(root, ['host', 'dev'])).code).toBe(1);
    ws.host.vars.OSHIETE_ADMINS = 'a:b';
    expect((await run(root, ['host', 'dev', '--port', 'abc'])).code).toBe(1);
    expect(ws.host.dev.started).toHaveLength(0);
  });
});

describe('host publish', () => {
  it('検査して、画像を埋め込んだ定義を、管理者 API に送る。作ったパスワードを、1 回だけ出す', async () => {
    const root = project();
    fs.mkdirSync(path.join(root, 'img'));
    fs.writeFileSync(path.join(root, 'img', 'a.png'), PNG);
    const survey = demoSurvey();
    questionAt(survey, 0, 0).options = [
      { id: 'excel', label: 'Excel', image: 'img/a.png' },
      { id: 'paper', label: '紙' },
    ];
    const file = writeJson(path.join(root, 'survey.json'), survey);
    const r = await run(root, [
      'host',
      'publish',
      file,
      '--share',
      'distribute',
      '--deadline',
      '2026-12-31T23:59:00+09:00',
    ]);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({
      ok: true,
      id: ID,
      share: 'distribute',
      created: true,
      url: `${URL_BASE}/s/${ID}`,
      password: ws.host.api.generatedPassword,
    });
    const req = ws.host.api.requests.at(-1);
    expect(req).toMatchObject({ method: 'PUT', path: `/api/admin/surveys/${ID}`, query: {} });
    const body = req?.body as { survey: MutableSurvey; share: string; deadline: string; password?: string };
    expect(body.share).toBe('distribute');
    expect(body.deadline).toBe('2026-12-31T14:59:00.000Z');
    expect(body.password).toBeUndefined();
    expect(at(body.survey, 'sections.0.questions.0.options.0.image')).toBe(PNG_URI);
    expect(at(body.survey, 'sections.0.questions.0.intent')).toBe('SECRET-INTENT-TOOL');

    // 更新（同じ id）：パスワードは、もう出ない
    const again = await run(root, ['host', 'publish', file, '--share', 'distribute']);
    expect(again.get('created')).toBe(false);
    expect(again.get('password')).toBeUndefined();
  });

  it('--password・--no-password を、そのまま送る。同時には、使えない', async () => {
    const root = project();
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    const a = await run(root, ['host', 'publish', file, '--share', 'distribute', '--password', 'my-pass-1']);
    expect(a.code).toBe(0);
    expect(lastBody().password).toBe('my-pass-1');
    expect(a.get('password')).toBeUndefined();
    const b = await run(root, ['host', 'publish', file, '--share', 'distribute', '--no-password']);
    expect(lastBody().noPassword).toBe(true);
    const both = await run(root, [
      'host',
      'publish',
      file,
      '--share',
      'distribute',
      '--no-password',
      '--password',
      'x',
    ]);
    expect(both.code).toBe(1);
    expect(b.code).toBe(0);
  });

  it('--share がない・不正な締め切り・定義のエラーは、通信の前に断る', async () => {
    const root = project();
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    expect((await run(root, ['host', 'publish', file])).code).toBe(1);
    const date = await run(root, ['host', 'publish', file, '--share', 'distribute', '--deadline', '2026-12-31']);
    expect(date.code).toBe(1);
    expect((date.get('errors') as string[])[0]).toContain('タイムゾーン');
    const broken = writeJson(path.join(root, 'broken.json'), { id: 'x', title: 'x', sections: [] });
    const bad = await run(root, ['host', 'publish', broken, '--share', 'distribute']);
    expect(bad.code).toBe(1);
    expect(ws.host.api.requests).toHaveLength(0);
  });

  it('409 は、理由と --force を案内する。--force は ?force=1 を付けて上書きする', async () => {
    const root = project();
    await published(root);
    ws.host.api.addResponses(ID, [
      { rid: 'aaaa1111', status: 'submitted', doc: answersOf(demoSurvey(), fullAnswers()).doc },
    ]);
    const changed = demoSurvey({ title: '変えた' });
    const file = writeJson(path.join(root, 'v2.json'), changed);
    const r = await run(root, ['host', 'publish', file, '--share', 'distribute']);
    expect(r.code).toBe(1);
    const message = (r.get('errors') as string[]).join('\n');
    expect(message).toContain('--force');
    expect(message).toContain('share');
    const forced = await run(root, ['host', 'publish', file, '--share', 'distribute', '--force']);
    expect(forced.code).toBe(0);
    expect(ws.host.api.requests.at(-1)?.query).toEqual({ force: '1' });
    // share の変更は、--force でも、断られる
    const share = await run(root, ['host', 'publish', file, '--share', 'collaborate', '--force']);
    expect(share.code).toBe(1);
  });

  it('collaborate も、配布と同じ出力（警告は出さない）', async () => {
    const root = project();
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    const r = await run(root, ['host', 'publish', file, '--share', 'collaborate']);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({ ok: true, share: 'collaborate', created: true, warnings: [] });
    expect(lastBody().share).toBe('collaborate');
  });
});

describe('host status', () => {
  it('状態を、回答者から見た呼び名で出す（公開中・参照のみ・期限切れ・閲覧禁止）', async () => {
    const root = project();
    await published(root);
    const s = ws.host.api.surveys.get(ID);
    if (!s) throw new Error('公開されていない');
    const labelOf = async (): Promise<unknown> => (await run(root, ['host', 'status', ID])).get('surveys.0.state');
    expect(await labelOf()).toBe('公開中');
    s.deadline = '2026-01-01T00:00:00.000Z';
    expect(await labelOf()).toBe('期限切れ');
    s.status = 'closed';
    expect(await labelOf()).toBe('参照のみ');
    s.status = 'hidden';
    const r = await run(root, ['host', 'status', ID]);
    expect(r.get('surveys.0')).toMatchObject({
      state: '閲覧禁止',
      effectiveStatus: 'hidden',
      url: `${URL_BASE}/s/${ID}`,
      respondents: { total: 0, submitted: 0, partial: 0 },
    });
  });

  it('id を省くと、一覧。ないアンケートは、断る', async () => {
    const root = project();
    await published(root);
    expect(((await run(root, ['host', 'status'])).get('surveys') as unknown[]).length).toBe(1);
    const r = await run(root, ['host', 'status', 'nope']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[])[0]).toContain('nope');
  });
});

describe('host pull', () => {
  async function withResponses(): Promise<string> {
    const root = project();
    await published(root);
    ws.host.api.addResponses(ID, [
      { rid: 'a1b2c3d4', status: 'submitted', doc: answersOf(demoSurvey(), fullAnswers()).doc },
      {
        rid: 'e5f6a7b8',
        status: 'partial',
        doc: answersOf(demoSurvey(), { tool: { value: 'paper' } }, { finished: false }).doc,
      },
    ]);
    return root;
  }

  it('回答を <rid>.md で書き出す。そのまま、collect に渡せる。既定の置き場は、コミットされない .oshiete/ の下', async () => {
    const root = await withResponses();
    const r = await run(root, ['host', 'pull', ID]);
    expect(r.code).toBe(0);
    const out = path.join(root, '.oshiete', 'host-answers', ID);
    expect(r.json).toMatchObject({
      ok: true,
      out,
      count: 2,
      submitted: 1,
      partial: 1,
      files: ['a1b2c3d4.md', 'e5f6a7b8.md'],
    });
    expect(fs.readdirSync(out).sort()).toEqual(['a1b2c3d4.md', 'e5f6a7b8.md']);
    const collected = await run(root, ['collect', out]);
    expect(collected.code).toBe(0);
    expect(collected.get('respondents') as unknown[]).toHaveLength(2);
  });

  it('--out・--csv で、置き場と、全員分の表を決める', async () => {
    const root = await withResponses();
    const r = await run(root, ['host', 'pull', ID, '--out', 'answers', '--csv', 'all/table.csv']);
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(root, 'answers', 'a1b2c3d4.md'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'all', 'table.csv'), 'utf8')).toBe(
      'rid,status\na1b2c3d4,submitted\ne5f6a7b8,partial\n',
    );
    expect(r.get('csv')).toBe(path.join(root, 'all', 'table.csv'));
  });

  it('サーバーの rid に、パスを抜ける文字があっても、書かない', async () => {
    const root = project();
    await published(root);
    ws.host.api.addResponses(ID, [
      { rid: '../../evil', status: 'submitted', doc: answersOf(demoSurvey(), fullAnswers()).doc },
    ]);
    const r = await run(root, ['host', 'pull', ID, '--out', 'answers']);
    expect(r.code).toBe(1);
    expect(fs.existsSync(path.join(root, 'answers'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'evil.md'))).toBe(false);
  });

  it('ないアンケート・id なしは、断る', async () => {
    const root = project();
    expect((await run(root, ['host', 'pull'])).code).toBe(1);
    const r = await run(root, ['host', 'pull', 'nope']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[])[0]).toContain('nope');
  });
});

describe('host close・hide・open・password', () => {
  it('close は、参照のみにする（一言つき）。hide は閲覧禁止。open は公開に戻す', async () => {
    const root = project();
    await published(root);
    const close = await run(root, ['host', 'close', ID, '--message', 'ありがとうございました']);
    expect(close.json).toMatchObject({
      ok: true,
      id: ID,
      status: 'closed',
      effectiveStatus: 'closed',
      state: '参照のみ',
    });
    expect(ws.host.api.requests.at(-1)).toMatchObject({
      method: 'POST',
      path: `/api/admin/surveys/${ID}/close`,
      body: { message: 'ありがとうございました' },
    });
    const hide = await run(root, ['host', 'hide', ID]);
    expect(hide.json).toMatchObject({ status: 'hidden', state: '閲覧禁止' });
    expect(ws.host.api.requests.at(-1)?.path).toBe(`/api/admin/surveys/${ID}/hide`);
    const open = await run(root, ['host', 'open', ID]);
    expect(open.json).toMatchObject({ status: 'open', state: '公開中' });
    expect(ws.host.api.requests.at(-1)?.body).toEqual({});
  });

  it('open --deadline は、ISO で期限を変え、none で、期限をなくす。不正な値は、通信しない', async () => {
    const root = project();
    await published(root);
    const n = ws.host.api.requests.length;
    expect((await run(root, ['host', 'open', ID, '--deadline', 'tomorrow'])).code).toBe(1);
    expect(ws.host.api.requests).toHaveLength(n);
    const set = await run(root, ['host', 'open', ID, '--deadline', '2027-01-01T00:00:00Z']);
    expect(set.get('deadline')).toBe('2027-01-01T00:00:00.000Z');
    const none = await run(root, ['host', 'open', ID, '--deadline', 'none']);
    expect(ws.host.api.requests.at(-1)?.body).toEqual({ deadline: null });
    expect(none.get('deadline')).toBeNull();
  });

  it('open：期限が過ぎていると、effectiveStatus は closed のまま。期限を直す案内（note）を出す。直せば出ない', async () => {
    const root = project();
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    const pub = await run(root, [
      'host',
      'publish',
      file,
      '--share',
      'distribute',
      '--deadline',
      '2020-01-01T00:00:00Z',
    ]);
    expect(pub.code).toBe(0);
    const open = await run(root, ['host', 'open', ID]);
    expect(open.json).toMatchObject({ status: 'open', effectiveStatus: 'closed', state: '参照のみ' });
    expect(String(open.get('note'))).toContain('--deadline');
    const fixed = await run(root, ['host', 'open', ID, '--deadline', 'none']);
    expect(fixed.json).toMatchObject({ effectiveStatus: 'open', state: '公開中' });
    expect(fixed.get('note')).toBeUndefined();
  });

  it('password は、省くと作って 1 回だけ出す。--password・--no-password は、そのまま送る', async () => {
    const root = project();
    await published(root);
    const gen = await run(root, ['host', 'password', ID]);
    expect(gen.get('password')).toBe(ws.host.api.generatedPassword);
    expect(ws.host.api.requests.at(-1)?.body).toEqual({});
    const set = await run(root, ['host', 'password', ID, '--password', 'new-pass-9']);
    expect(set.code).toBe(0);
    expect(set.get('password')).toBeUndefined();
    expect(ws.host.api.requests.at(-1)?.body).toEqual({ password: 'new-pass-9' });
    expect(everything(set)).not.toContain('new-pass-9');
    await run(root, ['host', 'password', ID, '--no-password']);
    expect(ws.host.api.requests.at(-1)?.body).toEqual({ noPassword: true });
    expect((await run(root, ['host', 'password', ID, '--no-password', '--password', 'x'])).code).toBe(1);
  });

  it('ないアンケートは、日本語で断る。id なしは使い方を出す', async () => {
    const root = project();
    const r = await run(root, ['host', 'close', 'nope']);
    expect(r.code).toBe(1);
    expect((r.get('errors') as string[])[0]).toContain('nope');
    for (const sub of ['close', 'hide', 'open', 'password', 'pull'])
      expect((await run(root, ['host', sub])).code, sub).toBe(1);
  });
});

describe('ヘルプ・サブコマンド', () => {
  it('host --help と、サブコマンドごとの --help が、日本語で読める。トップにも出る', async () => {
    const top = await ws.run(['--help']);
    expect(top.stdout).toContain('host deploy');
    expect(top.stdout).toContain('host hide');
    const root = await ws.run(['host', '--help']);
    expect(root.code).toBe(0);
    for (const w of ['OSHIETE_HOST_PASSWORD', 'host init', 'host publish', 'host hide'])
      expect(root.stdout).toContain(w);
    const sub = await ws.run(['host', 'publish', '--help']);
    expect(sub.stdout).toContain('--share');
    expect(sub.stdout).toContain('--no-password');
    const viaHelp = await ws.run(['help', 'host', 'deploy']);
    expect(viaHelp.stdout).toContain('--admins-file');
    expect(viaHelp.stdout).toContain('--dry-run');
  });

  it('サブコマンドがない・未知のときは、使えるものを出す', async () => {
    for (const argv of [['host'], ['host', 'nope']]) {
      const r = await ws.run(argv);
      expect(r.code).toBe(1);
      expect((r.get('errors') as string[]).join('\n')).toContain('deploy');
    }
  });
});

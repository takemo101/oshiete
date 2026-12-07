// CLI（ホスト型）：host destroy。確認（--confirm・バックアップの指定）・バックアップしてから消す順序・再実行・host.json。
// 管理者 API・wrangler は、偽物（test/support/host-fakes.ts）。実際の Cloudflare には触らない。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answersOf, fullAnswers } from '../support/answers';
import { demoSurvey } from '../support/demo-survey';
import { ACCESS_CLIENT_ID, ACCESS_CLIENT_SECRET, ADMIN_PASSWORD, ADMIN_USER } from '../support/host-fakes';
import { type Run, type Workspace, workspace, writeJson } from './helpers';

let ws: Workspace;
beforeEach(() => {
  ws = workspace();
});
afterEach(async () => {
  await ws.cleanup();
});

const URL_BASE = 'https://survey.example.workers.dev';
const NAME = 'my-proj';
const run = (root: string, argv: readonly string[]): Promise<Run> => ws.run([...argv, '--root', root], { cwd: root });
const errorsOf = (r: Run): string => (r.get('errors') as string[]).join('\n');
const everything = (r: Run): string => `${r.stdout}${r.stderr}`;
const hostJson = (root: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(root, '.oshiete', 'host.json'), 'utf8'));
const wranglerCalls = (): string[] => ws.host.runner.calls.map((c) => c.args.slice(2).join(' '));

/** init 済み・デプロイ済みの設定（host.json）と、公開済みのアンケート 2 つ（回答つき） */
async function deployed(config: Record<string, unknown> = {}): Promise<string> {
  const root = ws.work();
  await run(root, ['host', 'init', '--name', NAME]);
  const hostFile = path.join(root, '.oshiete', 'host.json');
  // 公開は、basic で行い、そのあとで、テストが決める設定（auth など）にする
  writeJson(hostFile, { url: URL_BASE, user: ADMIN_USER });
  for (const id of ['demo-survey', 'second']) {
    const file = writeJson(path.join(root, `${id}.json`), { ...demoSurvey(), id });
    expect((await run(root, ['host', 'publish', file, '--share', 'distribute'])).code).toBe(0);
  }
  ws.host.api.addResponses('demo-survey', [
    { rid: 'a1b2c3d4', status: 'submitted', doc: answersOf(demoSurvey(), fullAnswers()).doc },
    {
      rid: 'e5f6a7b8',
      status: 'partial',
      doc: answersOf(demoSurvey(), { tool: { value: 'paper' } }, { finished: false }).doc,
    },
  ]);
  writeJson(hostFile, { url: URL_BASE, user: ADMIN_USER, adminsSet: true, sessionSecretSet: true, ...config });
  ws.host.api.requests.length = 0;
  return root;
}

describe('host destroy：確認', () => {
  it('--confirm が、name と違うなら、何も実行しない（通信も、しない）', async () => {
    const root = await deployed();
    const r = await run(root, ['host', 'destroy', '--no-backup', '--confirm', 'other-name']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('一致しません');
    expect(errorsOf(r)).toContain(NAME);
    expect(ws.host.runner.calls).toHaveLength(0);
    expect(ws.host.api.requests).toHaveLength(0);
    expect(hostJson(root).url).toBe(URL_BASE);
  });

  it('--confirm がなければ、消す対象を示して、断る', async () => {
    const root = await deployed();
    const r = await run(root, ['host', 'destroy', '--no-backup']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain(`--confirm ${NAME}`);
    expect(errorsOf(r)).toContain(`${NAME}-db`);
    expect(ws.host.runner.calls).toHaveLength(0);
  });

  it('--backup も --no-backup もなければ、両方の書き方を出して、断る。両方あっても、断る', async () => {
    const root = await deployed();
    const none = await run(root, ['host', 'destroy', '--confirm', NAME]);
    expect(none.code).toBe(1);
    expect(errorsOf(none)).toContain('--backup <dir>');
    expect(errorsOf(none)).toContain('--no-backup');
    const both = await run(root, ['host', 'destroy', '--confirm', NAME, '--backup', 'b', '--no-backup']);
    expect(both.code).toBe(1);
    expect(ws.host.runner.calls).toHaveLength(0);
    expect(ws.host.api.requests).toHaveLength(0);
  });

  it('wrangler.jsonc がなければ、断る', async () => {
    const r = await run(ws.work(), ['host', 'destroy', '--no-backup', '--confirm', NAME]);
    expect(r.code).toBe(1);
    expect(ws.host.runner.calls).toHaveLength(0);
  });
});

describe('host destroy --dry-run', () => {
  it('何も実行せず・接続せず・書かず、予定のコマンドを出す（--confirm は、いらない）', async () => {
    const root = await deployed();
    const r = await run(root, ['host', 'destroy', '--backup', 'backup', '--dry-run']);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({
      ok: true,
      dryRun: true,
      worker: NAME,
      d1: `${NAME}-db`,
      commands: [`npx --yes wrangler delete ${NAME} --force`, `npx --yes wrangler d1 delete ${NAME}-db -y`],
    });
    expect(ws.host.runner.calls).toHaveLength(0);
    expect(ws.host.api.requests).toHaveLength(0);
    expect(fs.existsSync(path.join(root, 'backup'))).toBe(false);
    expect(hostJson(root).url).toBe(URL_BASE);
  });

  it('バックアップの指定は、dry-run でも、必要。--keep-data なら、D1 の予定は、出ない', async () => {
    const root = await deployed();
    expect((await run(root, ['host', 'destroy', '--dry-run'])).code).toBe(1);
    const r = await run(root, ['host', 'destroy', '--no-backup', '--keep-data', '--dry-run']);
    expect(r.get('d1')).toBeNull();
    expect(r.get('commands')).toEqual([`npx --yes wrangler delete ${NAME} --force`]);
    expect((r.get('warnings') as string[]).join('\n')).toContain('バックアップされずに');
  });
});

describe('host destroy：バックアップして消す', () => {
  it('全アンケートを <dir>/<id>/ に書き出してから、wrangler delete → d1 delete（引数は配列）。出力に、対象と人数', async () => {
    const root = await deployed();
    // 書き出しが済んでから、wrangler が呼ばれる
    const seen: string[][] = [];
    ws.host.runner.script = () => {
      seen.push(fs.readdirSync(path.join(root, 'backup')).sort());
      return undefined;
    };
    const r = await run(root, ['host', 'destroy', '--backup', 'backup', '--confirm', NAME]);
    expect(r.code).toBe(0);
    expect(seen[0]).toEqual(['demo-survey', 'second']);
    expect(wranglerCalls()).toEqual([`delete ${NAME} --force`, `d1 delete ${NAME}-db -y`]);
    for (const c of ws.host.runner.calls) {
      expect(c.command).toBe('npx');
      expect(c.args.slice(0, 2)).toEqual(['--yes', 'wrangler']);
      expect(c.cwd).toBe(path.join(root, 'oshiete-host'));
      expect(c.stdin).toBeUndefined();
    }
    const dir = path.join(root, 'backup', 'demo-survey');
    expect(fs.readdirSync(dir).sort()).toEqual(['a1b2c3d4.md', 'definition.survey.json', 'e5f6a7b8.md', 'table.csv']);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'definition.survey.json'), 'utf8')).id).toBe('demo-survey');
    expect(fs.readFileSync(path.join(dir, 'table.csv'), 'utf8')).toContain('a1b2c3d4,submitted');
    expect(fs.readdirSync(path.join(root, 'backup', 'second')).sort()).toEqual(['definition.survey.json', 'table.csv']);
    expect(r.json).toMatchObject({
      ok: true,
      dryRun: false,
      worker: NAME,
      d1: `${NAME}-db`,
      backup: {
        dir: path.join(root, 'backup'),
        surveys: [
          { id: 'demo-survey', respondents: 2 },
          { id: 'second', respondents: 0 },
        ],
      },
      done: [`Worker「${NAME}」を消す`, `D1「${NAME}-db」を消す`],
      remaining: [],
    });
    expect((r.get('next') as string[]).join('\n')).toContain('oshiete-host/');
    // 手元のファイルは、消さない
    expect(fs.existsSync(path.join(root, 'oshiete-host', 'wrangler.jsonc'))).toBe(true);
  });

  it('バックアップが失敗したら、何も消さない（wrangler を、呼ばない）', async () => {
    const root = await deployed();
    ws.host.api.override = (req) => (req.path.endsWith('/table.csv') ? new Response('x', { status: 503 }) : undefined);
    const r = await run(root, ['host', 'destroy', '--backup', 'backup', '--confirm', NAME]);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('何も消していません');
    expect(ws.host.runner.calls).toHaveLength(0);
    expect(hostJson(root).url).toBe(URL_BASE);
    expect(r.get('done')).toEqual([]);
  });

  it('管理者のパスワードがなければ、バックアップできず、消さない', async () => {
    const root = await deployed();
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined;
    const r = await run(root, ['host', 'destroy', '--backup', 'backup', '--confirm', NAME]);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('OSHIETE_HOST_PASSWORD');
    expect(ws.host.runner.calls).toHaveLength(0);
  });

  it('access（サービストークン）でも、バックアップできる。後片づけに、Access の削除が出る', async () => {
    const root = await deployed({ auth: 'access', user: undefined });
    ws.host.api.auth = 'access';
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_ID = ACCESS_CLIENT_ID;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_SECRET = ACCESS_CLIENT_SECRET;
    const r = await run(root, ['host', 'destroy', '--backup', 'backup', '--confirm', NAME]);
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(root, 'backup', 'demo-survey', 'a1b2c3d4.md'))).toBe(true);
    expect((r.get('next') as string[]).join('\n')).toContain('Access のアプリケーション');
    expect(everything(r)).not.toContain(ACCESS_CLIENT_SECRET);
  });

  it('--no-backup は、接続しない（パスワードも、いらない）', async () => {
    const root = await deployed();
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined;
    const r = await run(root, ['host', 'destroy', '--no-backup', '--confirm', NAME]);
    expect(r.code).toBe(0);
    expect(r.get('backup')).toBeNull();
    expect(ws.host.api.requests).toHaveLength(0);
    expect((r.get('warnings') as string[]).join('\n')).toContain('--no-backup');
  });
});

describe('host destroy：途中の失敗・再実行・設定', () => {
  it('--keep-data では、D1 を消さない（next に、手で消す方法）', async () => {
    const root = await deployed();
    const r = await run(root, ['host', 'destroy', '--no-backup', '--keep-data', '--confirm', NAME]);
    expect(r.code).toBe(0);
    expect(wranglerCalls()).toEqual([`delete ${NAME} --force`]);
    expect(r.get('d1')).toBeNull();
    expect((r.get('next') as string[]).join('\n')).toContain(`wrangler d1 delete ${NAME}-db`);
  });

  it('Worker は消えたが D1 が失敗したら、そこで止まり、済み・残りを出す。再実行は、Worker が無くても、続きから消す', async () => {
    const root = await deployed();
    ws.host.runner.script = (req) =>
      req.args[2] === 'd1' ? { code: 1, stdout: '', stderr: 'X [ERROR] network trouble' } : undefined;
    const failed = await run(root, ['host', 'destroy', '--no-backup', '--confirm', NAME]);
    expect(failed.code).toBe(1);
    expect(failed.get('done')).toEqual([`Worker「${NAME}」を消す`]);
    expect(failed.get('remaining')).toEqual([`D1「${NAME}-db」を消す`]);
    expect(errorsOf(failed)).toContain('network trouble');
    expect(hostJson(root).url).toBe(URL_BASE);

    ws.host.runner.calls.length = 0;
    ws.host.runner.script = (req) =>
      req.args[2] === 'delete'
        ? { code: 1, stdout: '', stderr: 'X [ERROR] This Worker does not exist on your account. [code: 10007]' }
        : undefined;
    const again = await run(root, ['host', 'destroy', '--no-backup', '--confirm', NAME]);
    expect(again.code).toBe(0);
    expect(again.get('done')).toEqual([`Worker「${NAME}」を消す（すでに無い）`, `D1「${NAME}-db」を消す`]);
    expect((again.get('warnings') as string[]).join('\n')).toContain('文言に頼った');
  });

  it('見つからない系でない wrangler の失敗は、すでに無いとは、扱わない', async () => {
    const root = await deployed();
    ws.host.runner.script = () => ({ code: 1, stdout: '', stderr: 'X [ERROR] Authentication error [code: 10000]' });
    const r = await run(root, ['host', 'destroy', '--no-backup', '--confirm', NAME]);
    expect(r.code).toBe(1);
    expect(r.get('done')).toEqual([]);
    expect(r.get('remaining')).toHaveLength(2);
    expect(wranglerCalls()).toHaveLength(1);
  });

  it('成功すると、host.json の url と「設定済み」の目印だけが消える（user・auth は残る）', async () => {
    const root = await deployed({ auth: 'basic' });
    const r = await run(root, ['host', 'destroy', '--no-backup', '--confirm', NAME]);
    expect(r.code).toBe(0);
    expect(hostJson(root)).toEqual({ user: ADMIN_USER, auth: 'basic' });
    const config = fs.readFileSync(path.join(root, 'oshiete-host', 'wrangler.jsonc'), 'utf8');
    expect(config).toContain(`"name": "${NAME}"`);
  });

  it('D1 名は、wrangler.jsonc の database_name（なければ <name>-db）。秘密は、引数にも出力にも出ない', async () => {
    const root = await deployed();
    const file = path.join(root, 'oshiete-host', 'wrangler.jsonc');
    fs.writeFileSync(
      file,
      `{ "name": "${NAME}", "d1_databases": [{ "binding": "DB", "database_name": "custom-db" }] }`,
    );
    const r = await run(root, ['host', 'destroy', '--no-backup', '--confirm', NAME]);
    expect(r.code).toBe(0);
    expect(wranglerCalls()).toEqual([`delete ${NAME} --force`, 'd1 delete custom-db -y']);
    expect(everything(r)).not.toContain(ADMIN_PASSWORD);
    expect(ws.host.runner.calls.flatMap((c) => c.args).join(' ')).not.toContain(ADMIN_PASSWORD);
  });

  it('ヘルプに、destroy の使い方が出る', async () => {
    const r = await ws.run(['host', 'destroy', '--help']);
    expect(r.code).toBe(0);
    for (const w of ['--backup', '--no-backup', '--confirm', '--keep-data', '--dry-run']) expect(r.stdout).toContain(w);
    expect((await ws.run(['--help'])).stdout).toContain('host destroy');
  });
});

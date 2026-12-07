// CLI（ホスト型）：招待モード（host publish --access invite・host invite …・pull の名前・destroy のバックアップ）。
// 管理者 API は、契約どおりの偽物（test/support/host-fakes.ts）。**招待の URL・token が、出力に出ないこと**が、中心の確認。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answersOf, fullAnswers } from '../support/answers';
import { demoSurvey } from '../support/demo-survey';
import { ACCESS_CLIENT_ID, ACCESS_CLIENT_SECRET, ADMIN_USER } from '../support/host-fakes';
import { type Run, type Workspace, workspace, writeJson } from './helpers';

let ws: Workspace;
beforeEach(() => {
  ws = workspace();
});
afterEach(async () => {
  await ws.cleanup();
});

const ID = 'demo-survey';
const URL_BASE = 'https://survey.example.workers.dev';

const run = (root: string, argv: readonly string[]): Promise<Run> => ws.run([...argv, '--root', root], { cwd: root });
const everything = (r: Run): string => `${r.stdout}${r.stderr}`;
const errorsOf = (r: Run): string => (r.get('errors') as string[]).join('\n');
const urlFile = (root: string, name = 'urls.txt'): string => path.join(root, name);

/** 接続設定つきのプロジェクトに、invite のアンケートを公開しておく */
async function inviteProject(): Promise<string> {
  const root = ws.work();
  writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
  const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
  const r = await run(root, ['host', 'publish', file, '--share', 'distribute', '--access', 'invite']);
  expect(r.code).toBe(0);
  return root;
}

/** URL が、画面に出ていないこと（出力全体に `/i/` も、token も、ない） */
function expectNoSecrets(r: Run): void {
  const all = everything(r);
  expect(all).not.toContain('/i/');
  expect(all).not.toContain('TOKEN');
  for (const i of ws.host.api.surveys.get(ID)?.invites ?? []) expect(all).not.toContain(i.token);
}

describe('host publish --access', () => {
  it('invite は、本文に access を足す。パスワードも、回答用の URL も、出力に出ない（次の手順が出る）', async () => {
    const root = ws.work();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    const r = await run(root, ['host', 'publish', file, '--share', 'distribute', '--access', 'invite']);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({ ok: true, id: ID, share: 'distribute', access: 'invite', created: true });
    expect(r.get('password')).toBeUndefined();
    expect(r.get('url')).toBeUndefined();
    expect((r.get('next') as string[]).join('\n')).toContain('host invite add');
    expect(ws.host.api.requests.at(-1)?.body).toMatchObject({ access: 'invite' });
    expectNoSecrets(r);
  });

  it('--access invite に --password・--no-password・collaborate は、通信の前に断る', async () => {
    const root = ws.work();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    for (const extra of [['--password', 'x'], ['--no-password']]) {
      const r = await run(root, ['host', 'publish', file, '--share', 'distribute', '--access', 'invite', ...extra]);
      expect(r.code).toBe(1);
      expect(errorsOf(r)).toContain('パスワードは使いません');
    }
    const collab = await run(root, ['host', 'publish', file, '--share', 'collaborate', '--access', 'invite']);
    expect(collab.code).toBe(1);
    expect(errorsOf(collab)).toContain('配布');
    expect((await run(root, ['host', 'publish', file, '--share', 'distribute', '--access', 'mail'])).code).toBe(1);
    expect(ws.host.api.requests).toHaveLength(0);
  });

  it('--access password（既定）は、いままでどおり：パスワードを 1 回だけ出す', async () => {
    const root = ws.work();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    const file = writeJson(path.join(root, 'survey.json'), demoSurvey());
    const r = await run(root, ['host', 'publish', file, '--share', 'distribute']);
    expect(r.json).toMatchObject({ access: 'password', password: ws.host.api.generatedPassword });
    expect(ws.host.api.requests.at(-1)?.body).not.toHaveProperty('access');
  });
});

describe('host invite add', () => {
  it('名前ごとの URL を、--out（権限 600）にだけ書く。出力は、{ok, count, out, names}（URL なし）', async () => {
    const root = await inviteProject();
    const r = await run(root, [
      'host',
      'invite',
      'add',
      ID,
      '--name',
      '山田 太郎',
      '--name',
      '鈴木 花子',
      '--out',
      'urls.txt',
    ]);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({ ok: true, id: ID, count: 2, out: urlFile(root), names: ['山田 太郎', '鈴木 花子'] });
    expectNoSecrets(r);
    const file = urlFile(root);
    const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(
      new RegExp(`^山田 太郎\\t${URL_BASE.replaceAll('.', '\\.')}/s/${ID}/i/TOKEN[0-9a-f]{32}$`),
    );
    expect(lines[1]?.startsWith('鈴木 花子\t')).toBe(true);
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(ws.host.api.requests.at(-1)?.body).toEqual({ names: ['山田 太郎', '鈴木 花子'] });
  });

  it('--names-file（空行は飛ばす）と --expires（UTC に正規化）。ディレクトリは作る', async () => {
    const root = await inviteProject();
    fs.writeFileSync(path.join(root, 'names.txt'), '山田 太郎\n\n  鈴木 花子  \n');
    const r = await run(root, [
      'host',
      'invite',
      'add',
      ID,
      '--names-file',
      'names.txt',
      '--expires',
      '2026-12-31T23:59:00+09:00',
      '--out',
      'out/dir/urls.txt',
    ]);
    expect(r.code).toBe(0);
    expect(r.get('names')).toEqual(['山田 太郎', '鈴木 花子']);
    expect(r.get('expiresAt')).toBe('2026-12-31T14:59:00.000Z');
    expect(ws.host.api.requests.at(-1)?.body).toEqual({
      names: ['山田 太郎', '鈴木 花子'],
      expiresAt: '2026-12-31T14:59:00.000Z',
    });
    expect(fs.existsSync(path.join(root, 'out/dir/urls.txt'))).toBe(true);
    expectNoSecrets(r);
  });

  it('--out がなければ、通信せずに断る（URL を、画面に出さないため）', async () => {
    const root = await inviteProject();
    const n = ws.host.api.requests.length;
    const r = await run(root, ['host', 'invite', 'add', ID, '--name', '山田']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('--out');
    expect(ws.host.api.requests).toHaveLength(n);
    expect(ws.host.api.invitesOf(ID)).toHaveLength(0);
  });

  it('--out が既にあれば、--force がなければ、招待者を作る前に断る。--force は、上書きして 600', async () => {
    const root = await inviteProject();
    fs.writeFileSync(urlFile(root), 'old', { mode: 0o644 });
    const n = ws.host.api.requests.length;
    const r = await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--out', 'urls.txt']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('--force');
    expect(ws.host.api.requests).toHaveLength(n);
    expect(fs.readFileSync(urlFile(root), 'utf8')).toBe('old');
    const forced = await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--out', 'urls.txt', '--force']);
    expect(forced.code).toBe(0);
    expect(fs.readFileSync(urlFile(root), 'utf8')).toContain('山田\t');
    if (process.platform !== 'win32') expect(fs.statSync(urlFile(root)).mode & 0o777).toBe(0o600);
  });

  it('名前の入力ミス（重複・空・長すぎ・名前なし）は、通信の前に断る', async () => {
    const root = await inviteProject();
    const n = ws.host.api.requests.length;
    const dup = await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--name', ' 山田 ', '--out', 'u.txt']);
    expect(dup.code).toBe(1);
    expect(errorsOf(dup)).toContain('重複');
    expect((await run(root, ['host', 'invite', 'add', ID, '--name', '   ', '--out', 'u.txt'])).code).toBe(1);
    expect((await run(root, ['host', 'invite', 'add', ID, '--name', 'あ'.repeat(61), '--out', 'u.txt'])).code).toBe(1);
    expect((await run(root, ['host', 'invite', 'add', ID, '--out', 'u.txt'])).code).toBe(1);
    expect((await run(root, ['host', 'invite', 'add', ID, '--name', 'a\tb', '--out', 'u.txt'])).code).toBe(1);
    expect(ws.host.api.requests).toHaveLength(n);
  });

  it('既存と名前が重複すると、409：1 人も作らず、重複した名前を出す。--out も、書かない', async () => {
    const root = await inviteProject();
    await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--out', 'a.txt']);
    const r = await run(root, ['host', 'invite', 'add', ID, '--name', '鈴木', '--name', '山田', '--out', 'b.txt']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('重複');
    expect(errorsOf(r)).toContain('山田');
    expect(ws.host.api.invitesOf(ID)).toHaveLength(1);
    expect(fs.existsSync(path.join(root, 'b.txt'))).toBe(false);
    expectNoSecrets(r);
  });

  it('サーバーの 400（名前が不正）は、名前の一覧つきで出す', async () => {
    const root = await inviteProject();
    ws.host.api.override = () =>
      new Response(
        JSON.stringify({
          ok: false,
          kind: 'invalid-name',
          error: '使えません',
          message: '使えません',
          errors: ['使えません'],
          names: ['x'],
        }),
        { status: 400 },
      );
    const r = await run(root, ['host', 'invite', 'add', ID, '--name', 'x', '--out', 'u.txt']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('名前: x');
  });

  it('password のアンケートでは、409 not-invite-survey を、日本語で案内する', async () => {
    const root = ws.work();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    await run(root, ['host', 'publish', writeJson(path.join(root, 's.json'), demoSurvey()), '--share', 'distribute']);
    const r = await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--out', 'u.txt']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('招待モードではありません');
    expect(fs.existsSync(path.join(root, 'u.txt'))).toBe(false);
  });

  it('URL を書けなかったら、URL を出さずに、再発行を案内する', async () => {
    if (process.getuid?.() === 0) return; // root は、書けてしまう
    const root = await inviteProject();
    const dir = path.join(root, 'locked');
    fs.mkdirSync(dir);
    // 招待者を作る要求のときに、出力先を、書けなくする（作る前の確認は、通る）
    ws.host.api.override = (req) => {
      if (req.method === 'POST' && req.path.endsWith('/invites')) fs.chmodSync(dir, 0o500);
      return undefined;
    };
    try {
      const r = await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--out', 'locked/urls.txt']);
      expect(r.code).toBe(1);
      expect(errorsOf(r)).toContain('reissue');
      expect(ws.host.api.invitesOf(ID)).toHaveLength(1);
      expectNoSecrets(r);
    } finally {
      fs.chmodSync(dir, 0o700);
    }
  });

  it('access（サービストークン）でも、同じ', async () => {
    const root = await inviteProject();
    writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, auth: 'access' });
    ws.host.api.auth = 'access';
    ws.host.vars.OSHIETE_HOST_PASSWORD = undefined;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_ID = ACCESS_CLIENT_ID;
    ws.host.vars.OSHIETE_HOST_ACCESS_CLIENT_SECRET = ACCESS_CLIENT_SECRET;
    const r = await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--out', 'u.txt']);
    expect(r.code).toBe(0);
    expect(everything(r)).not.toContain(ACCESS_CLIENT_SECRET);
    expectNoSecrets(r);
  });
});

describe('host invite list・reissue・revoke・remove・expire・rename', () => {
  async function withInvites(): Promise<string> {
    const root = await inviteProject();
    const r = await run(root, ['host', 'invite', 'add', ID, '--name', '山田', '--name', '鈴木', '--out', 'urls.txt']);
    expect(r.code).toBe(0);
    return root;
  }

  it('list は、状態つきの一覧。URL・token を含まない', async () => {
    const root = await withInvites();
    const yamada = ws.host.api.invitesOf(ID)[0];
    if (!yamada) throw new Error('招待者がいない');
    yamada.firstOpenedAt = '2026-12-07T02:00:00.000Z';
    yamada.submittedAt = '2026-12-07T03:00:00.000Z';
    const r = await run(root, ['host', 'invite', 'list', ID]);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({ ok: true, id: ID, total: 2, counts: { submitted: 1, unopened: 1 } });
    expect(r.get('invites.0')).toMatchObject({ name: '山田', status: 'submitted' });
    expect(r.get('invites.0.url')).toBeUndefined();
    expectNoSecrets(r);
  });

  it('名前でも inv_… でも指せる。reissue は、新しい URL を --out にだけ書く（古い URL は、変わる）', async () => {
    const root = await withInvites();
    const [yamada, suzuki] = ws.host.api.invitesOf(ID);
    if (!yamada || !suzuki) throw new Error('招待者がいない');
    const oldToken = yamada.token;
    const byName = await run(root, ['host', 'invite', 'reissue', ID, '山田', '--out', 'new.txt']);
    expect(byName.code).toBe(0);
    expect(byName.json).toMatchObject({
      ok: true,
      id: ID,
      inviteId: yamada.id,
      name: '山田',
      out: path.join(root, 'new.txt'),
    });
    expect(byName.get('count')).toBeUndefined();
    expect(yamada.token).not.toBe(oldToken);
    expect(fs.readFileSync(path.join(root, 'new.txt'), 'utf8')).toContain(yamada.token);
    expectNoSecrets(byName);
    const byId = await run(root, ['host', 'invite', 'reissue', ID, suzuki.id, '--out', 'new2.txt']);
    expect(byId.code).toBe(0);
    expect(byId.json).toMatchObject({ inviteId: suzuki.id, name: '鈴木' });
    if (process.platform !== 'win32') expect(fs.statSync(path.join(root, 'new.txt')).mode & 0o777).toBe(0o600);
  });

  it('reissue は、--out がない・既にあるときは、再発行する前に断る（古い URL を、無効にしない）', async () => {
    const root = await withInvites();
    const token = ws.host.api.invitesOf(ID)[0]?.token;
    expect((await run(root, ['host', 'invite', 'reissue', ID, '山田'])).code).toBe(1);
    expect((await run(root, ['host', 'invite', 'reissue', ID, '山田', '--out', 'urls.txt'])).code).toBe(1);
    expect(ws.host.api.invitesOf(ID)[0]?.token).toBe(token);
    expect(ws.host.api.requests.filter((q) => q.path.endsWith('/reissue'))).toHaveLength(0);
  });

  it('見つからない名前・複数の一致は、失敗。id なしも、断る', async () => {
    const root = await withInvites();
    const none = await run(root, ['host', 'invite', 'revoke', ID, '誰もいない']);
    expect(none.code).toBe(1);
    expect(errorsOf(none)).toContain('見つかりません');
    const invites = ws.host.api.invitesOf(ID);
    const first = invites[0];
    if (!first) throw new Error('招待者がいない');
    invites.push({ ...first, id: 'inv_dup', token: 'TOKENdup' }); // 偽の API の不整合：同名が 2 人
    const dup = await run(root, ['host', 'invite', 'revoke', ID, '山田']);
    expect(dup.code).toBe(1);
    expect(errorsOf(dup)).toContain('複数');
    expect((await run(root, ['host', 'invite', 'revoke', ID])).code).toBe(1);
    expect(ws.host.api.requests.filter((q) => q.path.endsWith('/revoke'))).toHaveLength(0);
  });

  it('revoke は URL を無効にし、remove は招待者を消す', async () => {
    const root = await withInvites();
    const revoke = await run(root, ['host', 'invite', 'revoke', ID, '山田']);
    expect(revoke.json).toMatchObject({ ok: true, action: 'revoke', name: '山田' });
    expect(ws.host.api.invitesOf(ID)[0]?.revokedAt).not.toBeNull();
    const remove = await run(root, ['host', 'invite', 'remove', ID, '鈴木']);
    expect(remove.json).toMatchObject({ ok: true, action: 'remove' });
    expect(ws.host.api.invitesOf(ID).map((i) => i.name)).toEqual(['山田']);
    expectNoSecrets(revoke);
  });

  it('expire は、--at（UTC に正規化）か --clear。どちらもない・両方は、断る', async () => {
    const root = await withInvites();
    const at = await run(root, ['host', 'invite', 'expire', ID, '山田', '--at', '2027-01-01T00:00:00Z']);
    expect(at.get('expiresAt')).toBe('2027-01-01T00:00:00.000Z');
    expect(ws.host.api.invitesOf(ID)[0]?.expiresAt).toBe('2027-01-01T00:00:00.000Z');
    const clear = await run(root, ['host', 'invite', 'expire', ID, '山田', '--clear']);
    expect(clear.code).toBe(0);
    expect(clear.json).toMatchObject({ followsSurveyDeadline: true });
    expect(clear.get('expiresAt')).toBeUndefined();
    expect(ws.host.api.requests.at(-1)?.body).toEqual({ expiresAt: null });
    expect((await run(root, ['host', 'invite', 'expire', ID, '山田'])).code).toBe(1);
    expect(
      (await run(root, ['host', 'invite', 'expire', ID, '山田', '--at', '2027-01-01T00:00:00Z', '--clear'])).code,
    ).toBe(1);
    expect((await run(root, ['host', 'invite', 'expire', ID, '山田', '--at', 'tomorrow'])).code).toBe(1);
  });

  it('rename は、新しい名前（検査つき）。既存と重複すると、409', async () => {
    const root = await withInvites();
    const ok = await run(root, ['host', 'invite', 'rename', ID, '山田', '--to', '  山田 一郎 ']);
    expect(ok.code).toBe(0);
    expect(ok.json).toMatchObject({ name: '山田', newName: '山田 一郎' });
    expect(ws.host.api.invitesOf(ID)[0]?.name).toBe('山田 一郎');
    const dup = await run(root, ['host', 'invite', 'rename', ID, '山田 一郎', '--to', '鈴木']);
    expect(dup.code).toBe(1);
    expect(errorsOf(dup)).toContain('重複');
    expect((await run(root, ['host', 'invite', 'rename', ID, '鈴木'])).code).toBe(1);
    expect((await run(root, ['host', 'invite', 'rename', ID, '鈴木', '--to', ''])).code).toBe(1);
  });

  it('未知のサブコマンドは、使えるものを出す。ヘルプに、使い方が出る', async () => {
    const r = await ws.run(['host', 'invite', 'nope']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('reissue');
    const help = await ws.run(['host', 'invite', '--help']);
    for (const w of ['--out', '--names-file', '--expires', 'reissue', 'expire', 'rename', 'URL は、画面に'])
      expect(help.stdout).toContain(w);
    expect((await ws.run(['--help'])).stdout).toContain('host invite');
    expect((await ws.run(['host', 'publish', '--help'])).stdout).toContain('--access');
  });
});

describe('host pull・destroy：記名', () => {
  async function answered(): Promise<string> {
    const root = await inviteProject();
    ws.host.api.addResponses(ID, [
      { rid: 'inv_0001', name: '山田 太郎', status: 'submitted', doc: answersOf(demoSurvey(), fullAnswers()).doc },
      {
        rid: 'inv_0002',
        name: '鈴木 花子',
        status: 'partial',
        doc: answersOf(demoSurvey(), { tool: { value: 'paper' } }, { finished: false }).doc,
      },
    ]);
    return root;
  }

  it('pull は、inv_… のファイルの先頭に「名前:」を書く。collect で、そのまま読める。匿名のアンケートには、書かない', async () => {
    const root = await answered();
    const r = await run(root, ['host', 'pull', ID, '--out', 'answers', '--csv', 'all.csv']);
    expect(r.code).toBe(0);
    expect(r.get('files')).toEqual(['inv_0001.md', 'inv_0002.md']);
    const text = fs.readFileSync(path.join(root, 'answers', 'inv_0001.md'), 'utf8');
    expect(text.startsWith('名前: 山田 太郎\n\n')).toBe(true);
    expect(fs.readFileSync(path.join(root, 'all.csv'), 'utf8')).toContain('inv_0001,山田 太郎,submitted');
    const collected = await run(root, ['collect', 'answers']);
    expect(collected.code).toBe(0);
    expect(collected.get('respondents') as unknown[]).toHaveLength(2);

    // 匿名（password）のアンケートは、名前なし
    const other = ws.work();
    writeJson(path.join(other, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    await run(other, [
      'host',
      'publish',
      writeJson(path.join(other, 's.json'), { ...demoSurvey(), id: 'anon' }),
      '--share',
      'distribute',
    ]);
    ws.host.api.addResponses('anon', [
      { rid: 'a1b2c3d4', status: 'submitted', doc: answersOf(demoSurvey(), fullAnswers()).doc },
    ]);
    await run(other, ['host', 'pull', 'anon', '--out', 'answers']);
    expect(fs.readFileSync(path.join(other, 'answers', 'a1b2c3d4.md'), 'utf8').startsWith('名前:')).toBe(false);
  });

  it('destroy のバックアップに、invites.csv（名前・状態・開封・提出・期限）を書く。URL・token は、入らない', async () => {
    const root = await answered();
    const added = await run(root, [
      'host',
      'invite',
      'add',
      ID,
      '--name',
      '山田',
      '--name',
      '佐藤',
      '--out',
      'urls.txt',
    ]);
    expect(added.code).toBe(0);
    const yamada = ws.host.api.invitesOf(ID)[0];
    if (yamada) yamada.submittedAt = '2026-12-07T03:00:00.000Z';
    const r = await run(root, [
      'host',
      'destroy',
      '--backup',
      'backup',
      '--no-backup'.slice(0, 0) || '--confirm',
      path.basename(root) === '' ? 'x' : 'my-proj',
    ]);
    // 上の confirm は、wrangler.jsonc がないので失敗する：下で、init してから行う
    expect(r.code).toBe(1);
    await run(root, ['host', 'init', '--name', 'my-proj']);
    const done = await run(root, ['host', 'destroy', '--backup', 'backup', '--confirm', 'my-proj']);
    expect(done.code).toBe(0);
    const dir = path.join(root, 'backup', ID);
    expect(fs.readdirSync(dir).sort()).toEqual([
      'definition.survey.json',
      'inv_0001.md',
      'inv_0002.md',
      'invites.csv',
      'table.csv',
    ]);
    const csv = fs.readFileSync(path.join(dir, 'invites.csv'), 'utf8');
    expect(csv).toContain('名前');
    expect(csv).toContain('山田');
    expect(csv).toContain('佐藤');
    expect(csv).toContain('submitted');
    expect(csv).not.toContain('/i/');
    expect(csv).not.toContain('TOKEN');
    expectNoSecrets(done);
  });
});

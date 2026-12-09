// CLI（ホスト型）：host import（回答ファイルの取り込み）。管理者 API は、契約どおりの偽物（test/support/host-fakes.ts）。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answersOf, fullAnswers } from '../support/answers';
import { demoSurvey } from '../support/demo-survey';
import { ADMIN_USER } from '../support/host-fakes';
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
const errorsOf = (r: Run): string => (r.get('errors') as string[]).join('\n');

async function published(access: string[] = [], share = 'distribute', id = ID): Promise<string> {
  const root = ws.work();
  writeJson(path.join(root, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
  const file = writeJson(path.join(root, 'survey.json'), { ...demoSurvey(), id });
  expect((await run(root, ['host', 'publish', file, '--share', share, ...access])).code).toBe(0);
  return root;
}

/** 回答ファイル（.md）を、作る。`name` を変えると、回答の中身（respondent）が変わり、別の本文になる */
function answerFile(root: string, file: string, respondent: string, survey: object = demoSurvey()): string {
  const { md } = answersOf(survey, fullAnswers(), { respondent });
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), md);
  return md;
}

describe('host import', () => {
  it('回答ファイルを送り、報告にパスを添えて出す。回答の本文は、出さない', async () => {
    const root = await published();
    answerFile(root, 'a/one.md', '山田');
    answerFile(root, 'a/two.md', '鈴木');
    const r = await run(root, ['host', 'import', ID, 'a/one.md', 'a/two.md']);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({
      ok: true,
      id: ID,
      dryRun: false,
      imported: 2,
      duplicates: 0,
      skipped: [],
      warnings: [],
    });
    expect(r.get('files.0')).toMatchObject({ path: 'a/one.md', status: 'imported' });
    expect(r.get('files.1.path')).toBe('a/two.md');
    expect(ws.host.api.surveys.get(ID)?.responses).toHaveLength(2);
    expect(ws.host.api.requests.at(-1)).toMatchObject({ method: 'POST', path: `/api/admin/surveys/${ID}/import` });
    expect(ws.host.api.requests.at(-1)?.body).toMatchObject({
      dryRun: false,
      files: [{ name: 'a/one.md' }, { name: 'a/two.md' }],
    });
    expect(r.stdout).not.toContain('引き継ぎが大変です'); // 回答の本文
  });

  it('--dry-run は、書かずに、同じ報告を出す', async () => {
    const root = await published();
    answerFile(root, 'one.md', '山田');
    const r = await run(root, ['host', 'import', ID, 'one.md', '--dry-run']);
    expect(r.json).toMatchObject({ ok: true, dryRun: true, imported: 1 });
    expect(ws.host.api.surveys.get(ID)?.responses).toHaveLength(0);
    expect(ws.host.api.requests.at(-1)?.body).toMatchObject({ dryRun: true });
  });

  it('同じファイルを、もう一度取り込むと、duplicates（増えない）。同じパスの重複指定は、1 回だけ送る', async () => {
    const root = await published();
    answerFile(root, 'one.md', '山田');
    await run(root, ['host', 'import', ID, 'one.md']);
    const again = await run(root, ['host', 'import', ID, 'one.md', 'one.md']);
    expect(again.json).toMatchObject({ imported: 0, duplicates: 1 });
    expect(again.get('files.0.status')).toBe('duplicate');
    expect(ws.host.api.surveys.get(ID)?.responses).toHaveLength(1);
    expect(ws.host.api.importBatches.at(-1)).toEqual(['one.md']);
  });

  it('別のアンケートのファイル・壊れたファイルは、skipped（理由つき）。ほかは、取り込む', async () => {
    const root = await published();
    answerFile(root, 'ok.md', '山田');
    answerFile(root, 'other.md', '鈴木', { ...demoSurvey(), id: 'other-survey' });
    fs.writeFileSync(path.join(root, 'broken.json'), '{ not json');
    const r = await run(root, ['host', 'import', ID, 'ok.md', 'other.md', 'broken.json']);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({ ok: true, imported: 1 });
    const skipped = r.get('skipped') as { path: string; reason: string }[];
    expect(skipped.map((s) => s.path).sort()).toEqual(['broken.json', 'other.md']);
    expect(skipped.find((s) => s.path === 'other.md')?.reason).toContain('別のアンケート');
    expect(r.get('files') as { path: string; status: string; reason?: string }[]).toContainEqual({
      path: 'other.md',
      status: 'skipped',
      reason: '別のアンケートの回答ファイルです',
    });
  });

  it('内容が変わっているときの警告に、パスを添える', async () => {
    const root = await published();
    answerFile(root, 'old.md', '山田', { ...demoSurvey(), description: '前の版' });
    const r = await run(root, ['host', 'import', ID, 'old.md']);
    expect(r.get('warnings.0')).toMatchObject({ path: 'old.md' });
  });

  it('.md・.json 以外・読めない・大きすぎるファイルは、送らずに skipped。送るものがなければ、接続もしない', async () => {
    const root = await published();
    fs.writeFileSync(path.join(root, 'notes.txt'), 'x');
    fs.mkdirSync(path.join(root, 'dir.md'));
    fs.writeFileSync(path.join(root, 'huge.json'), 'x'.repeat(1024 * 1024 + 1));
    const n = ws.host.api.requests.length;
    const r = await run(root, ['host', 'import', ID, 'notes.txt', 'missing.md', 'dir.md', 'huge.json']);
    expect(r.code).toBe(0);
    expect(r.json).toMatchObject({ ok: true, imported: 0, duplicates: 0 });
    const skipped = r.get('skipped') as { path: string; reason: string }[];
    expect(skipped.map((s) => s.path)).toEqual(['notes.txt', 'missing.md', 'dir.md', 'huge.json']);
    expect(skipped[0]?.reason).toContain('.md と .json');
    expect(skipped[1]?.reason).toContain('読めません');
    expect(skipped[3]?.reason).toContain('1MB');
    expect(ws.host.api.requests).toHaveLength(n);
  });

  it('200 ファイルごとに、分けて送る。報告は、合算する', async () => {
    const root = await published();
    const md = answerFile(root, 'base.md', 'x');
    const names: string[] = [];
    for (let i = 0; i < 201; i++) {
      names.push(`f${i}.md`);
      fs.writeFileSync(path.join(root, `f${i}.md`), md.replace('"name": "x"', `"name": "n${i}"`));
    }
    const r = await run(root, ['host', 'import', ID, ...names]);
    expect(r.code).toBe(0);
    expect(ws.host.api.importBatches.map((b) => b.length)).toEqual([200, 1]);
    expect((r.get('files') as unknown[]).length).toBe(201);
    expect((r.get('imported') as number) + (r.get('duplicates') as number)).toBe(201);
  });

  it('合計が大きいときも、分けて送る', async () => {
    const root = await published();
    const names: string[] = [];
    for (let i = 0; i < 10; i++) {
      names.push(`big${i}.md`);
      // 1MB 未満の、回答ファイルではない本文（サーバーは、skipped にする）
      fs.writeFileSync(path.join(root, `big${i}.md`), `${'x'.repeat(1000 * 1000)}${i}`);
    }
    const r = await run(root, ['host', 'import', ID, ...names]);
    expect(r.code).toBe(0);
    expect(ws.host.api.importBatches.length).toBeGreaterThan(1);
    expect((r.get('skipped') as unknown[]).length).toBe(10);
  });

  it('途中の送信が失敗したら、そこまでの取り込み済みの数と、続け方を出す', async () => {
    const root = await published();
    const md = answerFile(root, 'base.md', 'x');
    const names: string[] = [];
    for (let i = 0; i < 201; i++) {
      names.push(`f${i}.md`);
      fs.writeFileSync(path.join(root, `f${i}.md`), md.replace('"name": "x"', `"name": "n${i}"`));
    }
    let calls = 0;
    ws.host.api.override = () => (++calls === 2 ? new Response('x', { status: 503 }) : undefined);
    const r = await run(root, ['host', 'import', ID, ...names]);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('サーバーのエラー');
    expect(r.get('imported')).toBe(200);
    expect(r.get('note')).toContain('取り込み済み');
  });

  it('409 import-unsupported（共同回答・招待）は、日本語の理由で断る', async () => {
    const root = await published([], 'collaborate');
    answerFile(root, 'one.md', '山田');
    const r = await run(root, ['host', 'import', ID, 'one.md']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('取り込めません');
    expect(errorsOf(r)).toContain('パスワード');
    const root2 = await published(['--access', 'invite'], 'distribute', 'inv-survey');
    answerFile(root2, 'one.md', '山田', { ...demoSurvey(), id: 'inv-survey' });
    expect((await run(root2, ['host', 'import', 'inv-survey', 'one.md'])).code).toBe(1);
  });

  it('サーバーの 400 import-limit・404 は、日本語で出す', async () => {
    const root = await published();
    answerFile(root, 'one.md', '山田');
    ws.host.api.override = () =>
      new Response(JSON.stringify({ ok: false, kind: 'import-limit', error: 'x', message: 'x', errors: ['x'] }), {
        status: 400,
      });
    const limit = await run(root, ['host', 'import', ID, 'one.md']);
    expect(errorsOf(limit)).toContain('200 ファイル');
    const missing = await run(root, ['host', 'import', 'no-such', 'one.md']);
    expect(missing.code).toBe(1);
    expect(errorsOf(missing)).toContain('見つかりません');
  });

  it('id・ファイルがなければ、通信せずに断る。ヘルプに、使い方が出る', async () => {
    const root = await published();
    const n = ws.host.api.requests.length;
    expect((await run(root, ['host', 'import'])).code).toBe(1);
    const none = await run(root, ['host', 'import', ID]);
    expect(none.code).toBe(1);
    expect(errorsOf(none)).toContain('回答ファイル');
    expect(ws.host.api.requests).toHaveLength(n);
    const help = await ws.run(['host', 'import', '--help']);
    for (const w of ['--dry-run', 'skipped', 'duplicates', '1MB']) expect(help.stdout).toContain(w);
    expect((await ws.run(['--help'])).stdout).toContain('host import');
  });
});

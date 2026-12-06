// CLI の `export`（単体 HTML・AI モードのセッションから定義を取り出す）と `host export`（ホストから書き出す）。
// build → export の往復で、定義が顧客向けのまま戻ること・取り出した定義が check・build に通ることを確かめる。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stripForCustomer } from '../../src/shared';
import { demoSurvey, type MutableSurvey } from '../support/demo-survey';
import { ADMIN_PASSWORD, ADMIN_USER } from '../support/host-fakes';
import { PNG } from '../support/images';
import { FAKE_MERMAID, jsonScript } from '../support/public-dir';
import { type Run, type Workspace, workspace, writeJson } from './helpers';

let ws: Workspace;
beforeEach(() => {
  ws = workspace();
});
afterEach(async () => {
  await ws.cleanup();
});

const readText = (file: string): string => fs.readFileSync(file, 'utf8');
const readJson = (file: string): unknown => JSON.parse(readText(file));
const errorsOf = (r: Run): string => (r.get('errors') as string[]).join('\n');

/** 定義を build して、HTML のパスを返す */
async function built(w: string, survey: MutableSurvey = demoSurvey()): Promise<string> {
  const r = await ws.run([
    'build',
    writeJson(path.join(w, 'src', 'survey.json'), survey),
    '-o',
    path.join(w, 'x.html'),
  ]);
  expect(r.code, r.stdout).toBe(0);
  return String(r.get('out'));
}

describe('export <survey.html>', () => {
  it('build → export の往復：顧客向けの定義が戻り、check・build に、そのまま通る（intent・purpose は、出ない）', async () => {
    const w = ws.work();
    const html = await built(w);
    const r = await ws.run(['export', html, '-o', path.join(w, 'out', 'demo.survey.json')], { cwd: w });
    expect(r.code, r.stdout).toBe(0);
    expect(r.json).toMatchObject({ ok: true, id: 'demo-survey', source: 'html', includesIntent: false, questions: 8 });
    expect(r.get('note')).toContain('顧客向け');

    const out = String(r.get('out'));
    const text = readText(out);
    expect(JSON.parse(text)).toEqual(stripForCustomer(demoSurvey()));
    expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`); // 2 スペースの pretty-print・末尾に改行
    for (const secret of ['SECRET-PURPOSE', 'SECRET-INTENT-TOOL']) expect(text).not.toContain(secret);

    const checked = await ws.run(['check', out]);
    expect(checked.json).toMatchObject({ ok: true, errors: [], id: 'demo-survey', questions: 8 });
    // 取り出した定義から作り直した HTML は、元の HTML と、同じ定義・同じハッシュ
    const again = await ws.run(['build', out, '-o', path.join(w, 'again.html')]);
    expect(again.code).toBe(0);
    const first = readText(html);
    const second = readText(String(again.get('out')));
    expect(jsonScript(second, 'oshiete-survey')).toEqual(jsonScript(first, 'oshiete-survey'));
    expect(at2(jsonScript(second, 'oshiete-meta'), 'hash')).toBe(at2(jsonScript(first, 'oshiete-meta'), 'hash'));
  });

  it('既定の出力先は、現在のディレクトリの <id>.survey.json。画像は、埋め込んだまま、build し直せる（mermaid も）', async () => {
    const w = ws.work();
    const survey = demoSurvey({ description: '![図](pic.png)\n\n```mermaid\ngraph TD; A-->B\n```' });
    fs.mkdirSync(path.join(w, 'src'), { recursive: true });
    fs.writeFileSync(path.join(w, 'src', 'pic.png'), PNG);
    const html = await built(w, survey);
    const r = await ws.run(['export', html], { cwd: w });
    expect(r.code, r.stdout).toBe(0);
    expect(r.get('out')).toBe(path.join(w, 'demo-survey.survey.json'));
    const def = readJson(path.join(w, 'demo-survey.survey.json'));
    expect(JSON.stringify(def)).toContain('data:image/png;base64,');
    const rebuilt = await ws.run(['build', path.join(w, 'demo-survey.survey.json'), '-o', path.join(w, 'r.html')]);
    expect(rebuilt).toMatchObject({ code: 0 });
    expect(rebuilt.get('images')).toBe(0);
    expect(rebuilt.get('mermaid')).toBe(true);
    expect(readText(path.join(w, 'r.html'))).toContain(FAKE_MERMAID.slice(0, 30));
  });

  it('出力先のファイルが、既にあれば断る（元の定義を守る）。--force なら上書きする', async () => {
    const w = ws.work();
    const html = await built(w);
    const out = path.join(w, 'demo-survey.survey.json');
    fs.writeFileSync(out, '{"original":"intent を含む元の定義"}');
    const refused = await ws.run(['export', html], { cwd: w });
    expect(refused.code).toBe(1);
    expect(errorsOf(refused)).toContain('--force');
    expect(readText(out)).toBe('{"original":"intent を含む元の定義"}');
    const forced = await ws.run(['export', html, '--force'], { cwd: w });
    expect(forced.code).toBe(0);
    expect(readJson(out)).toMatchObject({ id: 'demo-survey' });
  });

  it('引数なし・ファイルなし・oshiete の HTML でない・定義が壊れている HTML は、何も書かずに失敗する', async () => {
    const w = ws.work();
    expect((await ws.run(['export'], { cwd: w })).code).toBe(1);
    const missing = await ws.run(['export', 'none.html'], { cwd: w });
    expect(errorsOf(missing)).toContain('ファイルがありません');
    fs.writeFileSync(path.join(w, 'plain.html'), '<html><body>ふつうのページ</body></html>');
    const plain = await ws.run(['export', 'plain.html'], { cwd: w });
    expect(plain.code).toBe(1);
    expect(errorsOf(plain)).toContain('oshiete の HTML ではありません');
    const bad = (body: string): string => `<script type="application/json" id="oshiete-survey">${body}</script>`;
    fs.writeFileSync(path.join(w, 'broken.html'), bad('{ nope'));
    expect(errorsOf(await ws.run(['export', 'broken.html'], { cwd: w }))).toContain('JSON として読めません');
    fs.writeFileSync(path.join(w, 'invalid.html'), bad('{"id":"x","title":"t"}'));
    const invalid = await ws.run(['export', 'invalid.html'], { cwd: w });
    expect(invalid.code).toBe(1);
    expect(errorsOf(invalid)).toContain('定義にエラーがあります');
    expect(fs.readdirSync(w).filter((f) => f.endsWith('.survey.json'))).toEqual([]);
  });

  it('ヘルプに、export と host export がある', async () => {
    expect((await ws.run(['--help'])).stdout).toContain('export <survey.html|session>');
    expect((await ws.run(['--help'])).stdout).toContain('host export <id>');
    expect((await ws.run(['export', '--help'])).stdout).toContain('--force');
    expect((await ws.run(['host', 'export', '--help'])).stdout).toContain('--html');
  });
});

describe('export <session>（AI モード）', () => {
  const root = (): string => path.join(ws.dir, 'project');
  const cli = (args: readonly string[], opts: { input?: string; cwd?: string } = {}): Promise<Run> =>
    ws.run([...args, '--root', root()], opts);

  it('intent を含む全体の定義を書き出す。AI が足した節（round）も入る。check・build に通る', async () => {
    fs.mkdirSync(root(), { recursive: true });
    const file = writeJson(path.join(root(), 'survey.json'), demoSurvey());
    expect((await cli(['open', file, '--no-open'])).code).toBe(0);
    const applied = await cli(['apply', 'demo-survey'], {
      input: JSON.stringify({
        append: [
          { title: '深掘り', questions: [{ id: 'why', type: 'text', title: '理由は？', intent: 'SECRET-INTENT-WHY' }] },
        ],
      }),
    });
    expect(applied.code, applied.stdout).toBe(0);

    const out = path.join(ws.dir, 'session.survey.json');
    const r = await cli(['export', 'demo-survey', '-o', out]);
    expect(r.code, r.stdout).toBe(0);
    expect(r.json).toMatchObject({
      ok: true,
      id: 'demo-survey',
      source: 'session',
      includesIntent: true,
      questions: 9,
    });
    expect(r.get('note')).toContain('intent');
    const def = readJson(out);
    const text = readText(out);
    expect(text).toContain('SECRET-INTENT-TOOL');
    expect(text).toContain('SECRET-PURPOSE');
    expect(text).toContain('SECRET-INTENT-WHY');
    expect(JSON.stringify(def)).toContain('"round":2');
    expect((await ws.run(['check', out])).json).toMatchObject({ ok: true, questions: 9 });
  });

  it('ないセッションは、見つからないと伝える（HTML は、拡張子つき）', async () => {
    fs.mkdirSync(root(), { recursive: true });
    const r = await cli(['export', 'nothing-here']);
    expect(r.code).toBe(1);
    expect(errorsOf(r)).toContain('nothing-here');
    expect(errorsOf(r)).toContain('拡張子つき');
  });
});

describe('host export', () => {
  const URL_BASE = 'https://survey.example.workers.dev';
  const project = (): string => {
    const dir = ws.work();
    writeJson(path.join(dir, '.oshiete', 'host.json'), { url: URL_BASE, user: ADMIN_USER });
    return dir;
  };
  const run = (dir: string, argv: readonly string[]): Promise<Run> => ws.run([...argv, '--root', dir], { cwd: dir });
  async function publishedIn(dir: string): Promise<void> {
    const file = writeJson(path.join(dir, 'survey.json'), demoSurvey());
    expect((await run(dir, ['host', 'publish', file, '--share', 'distribute'])).code).toBe(0);
  }

  it('既定は、保存された管理者の定義（intent を含む）。Basic 認証で、GET する。パスワードは、出力に出ない', async () => {
    const dir = project();
    await publishedIn(dir);
    const r = await run(dir, ['host', 'export', 'demo-survey']);
    expect(r.code, r.stdout).toBe(0);
    expect(r.json).toMatchObject({
      ok: true,
      id: 'demo-survey',
      kind: 'definition',
      includesIntent: true,
      questions: 8,
    });
    expect(r.get('out')).toBe(path.join(dir, 'demo-survey.survey.json'));
    expect(readJson(path.join(dir, 'demo-survey.survey.json'))).toEqual(demoSurvey());
    expect(r.stdout).not.toContain(ADMIN_PASSWORD);
    const req = ws.host.api.requests.at(-1);
    expect(req).toMatchObject({ method: 'GET', path: '/api/admin/surveys/demo-survey/definition' });
    expect(req?.headers.authorization).toMatch(/^Basic /);
  });

  it('--html：単体 HTML を書き出す（intent は、含まない）。-o・--force が効く', async () => {
    const dir = project();
    await publishedIn(dir);
    const out = path.join(dir, 'give', 'hearing.html');
    const r = await run(dir, ['host', 'export', 'demo-survey', '--html', '-o', out]);
    expect(r.code, r.stdout).toBe(0);
    expect(r.json).toMatchObject({ ok: true, kind: 'html', includesIntent: false, questions: 8, out });
    const html = readText(out);
    expect(html).not.toContain('SECRET-INTENT-TOOL');
    expect(jsonScript(html, 'oshiete-live')).toBeNull();
    expect(ws.host.api.requests.at(-1)?.path).toBe('/api/admin/surveys/demo-survey/html');
    const again = await run(dir, ['host', 'export', 'demo-survey', '--html', '-o', out]);
    expect(again.code).toBe(1);
    expect(errorsOf(again)).toContain('--force');
    expect((await run(dir, ['host', 'export', 'demo-survey', '--html', '-o', out, '--force'])).code).toBe(0);
  });

  it('ないアンケート・認証の失敗・oshiete でない返事は、何も書かずに失敗する', async () => {
    const dir = project();
    const none = await run(dir, ['host', 'export', 'nothing']);
    expect(none.code).toBe(1);
    expect(errorsOf(none)).toContain('見つかりません');
    await publishedIn(dir);
    ws.host.api.override = () => new Response('<html>not oshiete</html>', { status: 200 });
    const odd = await run(dir, ['host', 'export', 'demo-survey', '--html']);
    expect(odd.code).toBe(1);
    expect(errorsOf(odd)).toContain('サーバーの返事');
    ws.host.api.override = () => new Response('{ nope', { status: 200 });
    expect((await run(dir, ['host', 'export', 'demo-survey'])).code).toBe(1);
    expect(fs.existsSync(path.join(dir, 'demo-survey.survey.json'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'demo-survey.html'))).toBe(false);
    expect((await run(dir, ['host', 'export'])).code).toBe(1);
  });
});

const at2 = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

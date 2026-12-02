// 実プロセスの smoke テスト：バンドルした oshiete.js で、`open`（サーバーを子プロセスで起こす）→ HTTP（画面の操作）→ `poll`・`apply` → `stop` を、通しで確かめる。
// 残プロセスを残さない（afterAll で、サーバーを止める。止まらなければ kill する）。
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bundle } from '../../scripts/build-cli';
import { demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { makePublicDir } from '../support/public-dir';
import { rmTmp, tmpDir } from '../support/tmp';

let dir: string;
let root: string;
let cli: string;
let env: NodeJS.ProcessEnv;
let serverPid: number | undefined;
const children: ChildProcess[] = [];

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function run(
  args: readonly string[],
  input?: string,
): { code: number | null; json: Record<string, unknown> | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [cli, ...args, '--root', root], {
    input,
    encoding: 'utf8',
    env,
    timeout: 30_000,
  });
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    // JSON でない出力
  }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

interface Reply {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly text: string;
}

function httpRequest(
  port: number,
  method: string,
  p: string,
  opts: { cookie?: string; body?: unknown } = {},
): Promise<Reply> {
  const { promise, resolve, reject } = Promise.withResolvers<Reply>();
  const data = opts.body === undefined ? undefined : Buffer.from(JSON.stringify(opts.body));
  const headers: Record<string, string | number> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (data) headers['content-length'] = data.length;
  const req = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent: false }, (res) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () =>
      resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }),
    );
  });
  req.on('error', reject);
  req.end(data);
  return promise;
}

beforeAll(async () => {
  dir = tmpDir();
  root = path.join(dir, 'project');
  fs.mkdirSync(root);
  const out = path.join(dir, 'dist');
  await bundle(out);
  cli = path.join(out, 'oshiete.js');
  env = { ...process.env, NO_COLOR: '1', OSHIETE_PUBLIC_DIR: makePublicDir(path.join(dir, 'public')) };
});

afterAll(async () => {
  for (const c of children) c.kill('SIGKILL');
  run(['stop']);
  const pid = serverPid;
  if (pid !== undefined && alive(pid)) process.kill(pid, 'SIGKILL');
  rmTmp(dir);
});

describe('バンドル（oshiete.js）と、実プロセスのサーバー', () => {
  it('--help・--version（ルートの package.json の版）が、日本語で出る。バンドルは、node だけで動く', () => {
    const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8', env });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('使い方');
    expect(fs.readFileSync(cli, 'utf8').startsWith('#!/usr/bin/env node')).toBe(true);
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(spawnSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).stdout).toBe(
      `oshiete ${pkg.version}\n`,
    );
    expect(fs.readFileSync(path.join(path.dirname(cli), 'THIRD-PARTY-LICENSES.txt'), 'utf8')).toContain('hono');
  });

  it('open → 画面の操作（HTTP）→ poll → apply → SSE → stop を、通しで', async () => {
    const file = path.join(root, 'survey.json');
    fs.writeFileSync(file, JSON.stringify(demoSurvey()));
    const opened = run(['open', file, '--no-open']);
    expect(opened.code, opened.stdout + opened.stderr).toBe(0);
    const url = new URL(String(opened.json?.url));
    const port = Number(url.port);
    expect(url.searchParams.get('t')).toMatch(/^[0-9a-f]{48}$/);

    // .server.json：{pid, port, token}（合言葉を含むので、自分だけが読める）
    const serverJson = path.join(root, '.oshiete', '.server.json');
    const info = JSON.parse(fs.readFileSync(serverJson, 'utf8')) as { pid: number; port: number; token: string };
    serverPid = info.pid;
    expect(info.port).toBe(port);
    expect(fs.statSync(serverJson).mode & 0o077).toBe(0);
    expect(alive(info.pid)).toBe(true);
    expect(info.pid).not.toBe(process.pid);
    expect(port).toBeGreaterThanOrEqual(20000);
    expect(port).toBeLessThanOrEqual(32767);
    expect(run(['open', file, '--no-open']).json?.url).toBe(opened.json?.url); // 動いているサーバーを再利用する

    // 画面：?t= → Cookie → 画面
    const redirect = await httpRequest(port, 'GET', `${url.pathname}${url.search}`);
    expect(redirect.status).toBe(302);
    const cookie = String(redirect.headers['set-cookie']?.[0]).split(';')[0] ?? '';
    expect(cookie).toBe(`oshiete_t_${port}=${info.token}`);
    const page = await httpRequest(port, 'GET', url.pathname, { cookie });
    expect(page.status).toBe(200);
    expect(page.text).toContain('FAKE-ENGINE');
    expect(page.text).not.toContain('SECRET-');
    expect((await httpRequest(port, 'GET', `/api/s/demo-survey/state`)).status).toBe(401);

    // SSE を受けながら、poll を待たせて、画面から送る
    const sse = http.request({ host: '127.0.0.1', port, path: '/api/s/demo-survey/events', headers: { cookie } });
    const seen = Promise.withResolvers<string>();
    let buf = '';
    sse.on('response', (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buf += chunk;
        if (buf.includes('event: survey')) seen.resolve(buf);
      });
    });
    sse.on('error', () => undefined);
    sse.end();

    const poller = spawn(process.execPath, [cli, 'poll', 'demo-survey', '--root', root], { env });
    children.push(poller);
    let pollOut = '';
    poller.stdout.on('data', (d: Buffer) => (pollOut += d.toString()));
    const pollDone = Promise.withResolvers<number | null>();
    poller.on('exit', (code) => pollDone.resolve(code));

    expect(
      (await httpRequest(port, 'PUT', '/api/s/demo-survey/state', { cookie, body: stateBody(someAnswers()) })).status,
    ).toBe(200);
    const submit = await httpRequest(port, 'POST', '/api/s/demo-survey/submit', {
      cookie,
      body: stateBody(someAnswers()),
    });
    expect(submit.status).toBe(200);
    expect(await pollDone.promise).toBe(0);
    const feedback = JSON.parse(pollOut) as Record<string, unknown>;
    expect(feedback).toMatchObject({
      status: 'feedback',
      kind: 'submit',
      round: 1,
      session: 'demo-survey',
      progress: { answered: 4 },
    });
    expect(String(feedback.digest)).toContain('SECRET-INTENT-TOOL');

    // apply：画面へ SSE で届く
    const applied = run(
      ['apply', 'demo-survey'],
      JSON.stringify({
        round: 1,
        message: 'ありがとうございます',
        append: [{ title: '深掘り', questions: [{ id: 'why', type: 'text', title: '理由は？' }] }],
      }),
    );
    expect(applied.code, applied.stdout).toBe(0);
    expect(applied.json).toMatchObject({
      ok: true,
      round: 1,
      notified: true,
      appended: { ids: ['why'] },
      message: { id: 1 },
    });
    const events = await seen.promise;
    sse.destroy();
    expect(events).toContain('"title":"深掘り"');
    expect(events).toContain('ありがとうございます');
    expect(events).not.toContain('SECRET-');

    expect(run(['pull', 'demo-survey']).json).toMatchObject({ status: 'none' });
    const status = run(['status']).json as unknown as { session: string; url: string }[];
    expect(status[0]).toMatchObject({
      session: 'demo-survey',
      url: `http://127.0.0.1:${port}/s/demo-survey?t=${info.token}`,
    });

    // stop：プロセスが終わり、.server.json が消える。保存先は残る
    expect(run(['stop']).json).toEqual({ ok: true, stopped: true });
    // 実プロセスの終了を待つ（シグナルの配送と、終了処理は、非同期）
    for (let i = 0; i < 100 && alive(info.pid); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(alive(info.pid)).toBe(false);
    expect(fs.existsSync(serverJson)).toBe(false);
    expect(fs.existsSync(path.join(root, '.oshiete', 'demo-survey', 'answers.md'))).toBe(true);
    expect(run(['stop']).json).toEqual({ ok: true, stopped: false });
    // サーバーなしでも、ファイルだけで読める
    expect(run(['apply', 'demo-survey'], JSON.stringify({ message: 'サーバーなし' })).json).toMatchObject({
      ok: true,
      notified: false,
    });
  }, 60_000);
});

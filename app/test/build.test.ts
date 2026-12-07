// 配布物（skills/oshiete/oshiete.js・public/app.html・host/）が、ソースからビルドし直した結果と、一致すること。
// 古い成果物をコミットしたまま、ソースだけを変えた事故を、検出する（docs/development.md）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillDir = path.resolve(appDir, '..', 'skills', 'oshiete');
let out = '';

/** ホスト型（Cloudflare Workers）のデプロイの材料：skills/oshiete/host/ の中 */
const HOST_FILES = [
  'worker.js',
  'schema.sql',
  'wrangler.template.jsonc',
  'THIRD-PARTY-LICENSES.txt',
  'public/app.html',
  'public/admin.html',
  'public/admin.css',
  'public/admin.js',
  'public/mermaid.min.js',
];

function build(script: string, outdir: string): void {
  execFileSync('pnpm', ['exec', 'tsx', `scripts/${script}`, '--outdir', outdir], {
    cwd: appDir,
    stdio: 'pipe',
    env: { ...process.env, NODE_ENV: 'production' },
  });
}

describe('配布物が古くない', () => {
  beforeAll(() => {
    out = fs.mkdtempSync(path.join(os.tmpdir(), 'oshiete-build-'));
    build('build-web.ts', path.join(out, 'web'));
    build('build-cli.ts', path.join(out, 'cli'));
    build('build-host.ts', path.join(out, 'host'));
  }, 180_000);
  afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

  // [ビルドの出力先, 出力の中のファイル, コミット済みの場所]
  const targets: [string, string, string][] = [
    ['web', 'app.html', 'public/app.html'],
    ['web', 'THIRD-PARTY-LICENSES.txt', 'public/THIRD-PARTY-LICENSES.txt'],
    ['cli', 'oshiete.js', 'oshiete.js'],
    ['cli', 'THIRD-PARTY-LICENSES.txt', 'THIRD-PARTY-LICENSES.txt'],
    ...HOST_FILES.map((f): [string, string, string] => ['host', f, `host/${f}`]),
  ];
  for (const [dir, built, file] of targets) {
    it(`${file} が、ビルドし直した結果と同じ`, () => {
      const rebuilt = fs.readFileSync(path.join(out, dir, built));
      const committed = fs.readFileSync(path.join(skillDir, file));
      expect(rebuilt.equals(committed), `${file} が古いです。pnpm build をして、コミットしてください`).toBe(true);
    });
  }
});

describe('ホスト型の配布物', () => {
  const hostDir = path.join(skillDir, 'host');

  for (const file of HOST_FILES) {
    it(`host/${file} がある`, () => {
      expect(
        fs.existsSync(path.join(hostDir, file)),
        `host/${file} がありません。pnpm build をして、コミットしてください`,
      ).toBe(true);
    });
  }

  it('host/worker.js に node:* の import がない（Workers では動かない）', () => {
    const code = fs.readFileSync(path.join(hostDir, 'worker.js'), 'utf8');
    expect(code.match(/["']node:[a-z_/]+["']/g) ?? []).toEqual([]);
  });

  it('host/worker.js が、Durable Object のクラス（RoomDurableObject）を export する（共同回答の部屋。ないと、デプロイが通らない）', () => {
    const code = fs.readFileSync(path.join(hostDir, 'worker.js'), 'utf8');
    expect(code).toMatch(/export\s*\{[^}]*\bRoomDurableObject\b[^}]*\}/);
  });

  it('wrangler.template.jsonc は、ROOM（Durable Object）のバインディングと、SQLite バックエンドの migrations を持つ', () => {
    const text = fs.readFileSync(path.join(hostDir, 'wrangler.template.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const config: unknown = JSON.parse(text.replace(/__WORKER_NAME__/g, 'w'));
    expect(config).toMatchObject({
      durable_objects: { bindings: [{ name: 'ROOM', class_name: 'RoomDurableObject' }] },
      migrations: [{ tag: 'v1', new_sqlite_classes: ['RoomDurableObject'] }],
    });
  });

  it('wrangler.template.jsonc の vars：管理者の認証は basic が既定で、Access の設定は空（秘密ではない変数だけ）', () => {
    const text = fs.readFileSync(path.join(hostDir, 'wrangler.template.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const config: unknown = JSON.parse(text.replace(/__WORKER_NAME__/g, 'w'));
    expect(config).toMatchObject({ vars: { OSHIETE_AUTH: 'basic', OSHIETE_ACCESS_TEAM: '', OSHIETE_ACCESS_AUD: '' } });
  });

  it('wrangler.template.jsonc は、秘密を持たず、静的アセットを Worker の後ろに置く', () => {
    const text = fs.readFileSync(path.join(hostDir, 'wrangler.template.jsonc'), 'utf8');
    expect(text).toContain('__WORKER_NAME__');
    expect(text).toContain('"run_worker_first": true');
    const withoutComments = text.replace(/^\s*\/\/.*$/gm, '');
    expect(withoutComments).not.toMatch(/OSHIETE_ADMINS|OSHIETE_SESSION_SECRET/);
  });
});

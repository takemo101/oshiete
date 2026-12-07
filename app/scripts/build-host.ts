// ホスト型（Cloudflare Workers）のビルド：`skills/oshiete/host/` に、デプロイの材料を出す。
//   worker.js                 Hono のアプリ＋D1 のアダプタ＋Durable Object（`RoomDurableObject`）を、esbuild で 1 つにしたもの（ESM。`node:*` を含まない）
//   schema.sql                D1 のスキーマ（何度流しても同じ結果）
//   wrangler.template.jsonc   Wrangler 設定の雛形（`oshiete host init` が wrangler.jsonc にする）
//   THIRD-PARTY-LICENSES.txt  worker.js にバンドルした依存のライセンス
//   public/                   Workers の静的アセット：app.html（画面。build-web の出力のコピー）・admin.html・admin.css・admin.js・mermaid.min.js
// 使い方：`pnpm run build:host`（先に build:web）。既定の出力先は skills/oshiete/host/。`--outdir <dir>` で変える（テストは、/tmp に出す）。
// ビルドしたものは、コミットする。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readVersion } from './build-cli';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const skillDir = path.resolve(appDir, '..', 'skills', 'oshiete');
const hostSrc = path.join(appDir, 'src', 'host');
const adminSrc = path.join(appDir, 'src', 'host-admin');
/** 画面（app.html）・mermaid の出どころ（build-web の出力） */
const webPublic = path.join(skillDir, 'public');
/** MCP が返す、書き方の文書の出どころ */
const referencesDir = path.join(skillDir, 'references');

/** `--outdir <dir>`・`--outdir=<dir>` */
function outdirArg(argv: readonly string[]): string {
  const i = argv.findIndex((a) => a === '--outdir' || a.startsWith('--outdir='));
  if (i < 0) return path.join(skillDir, 'host');
  const a = argv[i] ?? '';
  const value = a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv[i + 1];
  if (!value) throw new Error('--outdir には、出力先のディレクトリが必要です');
  return path.resolve(process.cwd(), value);
}

function need(file: string, hint: string): string {
  if (!fs.existsSync(file)) throw new Error(`${file} がありません（${hint}）`);
  return file;
}

/** バンドルに入った npm のパッケージ（node_modules/<名前>）のライセンス */
function licensesOf(inputs: readonly string[]): { names: string[]; text: string } {
  const packages = new Map<string, string>();
  for (const input of inputs) {
    const at = input.lastIndexOf('node_modules/');
    if (at === -1) continue;
    const m = /^((?:@[^/]+\/)?[^/]+)\//.exec(input.slice(at + 'node_modules/'.length));
    if (!m?.[1]) continue;
    packages.set(m[1], path.resolve(appDir, input.slice(0, at + 'node_modules/'.length), m[1]));
  }
  const sections: string[] = [];
  for (const [name, dir] of [...packages].sort((a, b) => a[0].localeCompare(b[0]))) {
    const file = fs.readdirSync(dir).find((f) => /^(licen[sc]e|copying)/i.test(f));
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      version?: string;
      license?: string;
    };
    const body = file
      ? fs.readFileSync(path.join(dir, file), 'utf8').trim()
      : `ライセンス：${pkg.license ?? '（不明）'}（パッケージに、全文のファイルがない。package.json の license）`;
    sections.push(`## ${name} ${pkg.version ?? ''}\n\n${body}\n`);
  }
  return {
    names: [...packages.keys()],
    text: `worker.js にバンドルした依存のライセンス（ビルドのたびに、生成する）\n\n${sections.join('\n')}`,
  };
}

/** Worker をバンドルする。`node:*` が入ったら失敗（Workers で動かない） */
async function bundleWorker(outDir: string): Promise<string[]> {
  const result = await build({
    entryPoints: { worker: path.join(hostSrc, 'worker.ts') },
    outdir: outDir,
    bundle: true,
    platform: 'neutral',
    format: 'esm',
    target: 'es2022',
    conditions: ['workerd', 'worker', 'browser'],
    mainFields: ['module', 'main'],
    minify: true,
    legalComments: 'none',
    logLevel: 'silent',
    metafile: true,
    // 版と、MCP が返す書き方の文書を、埋め込む（Worker は、実行時にファイルを読まない）
    define: {
      __OSHIETE_VERSION__: JSON.stringify(readVersion()),
      __OSHIETE_GUIDES__: JSON.stringify({
        schema: fs.readFileSync(
          need(path.join(referencesDir, 'schema.md'), 'skills/oshiete/references/schema.md'),
          'utf8',
        ),
        design: fs.readFileSync(
          need(path.join(referencesDir, 'design-guide.md'), 'skills/oshiete/references/design-guide.md'),
          'utf8',
        ),
      }),
    },
    absWorkingDir: appDir,
  });
  const code = fs.readFileSync(path.join(outDir, 'worker.js'), 'utf8');
  const nodeImports = [...code.matchAll(/["']node:[a-z_/]+["']/g)].map((m) => m[0]);
  if (nodeImports.length > 0) {
    throw new Error(
      `worker.js に node:* の import が入っています（Workers では動きません）: ${[...new Set(nodeImports)].join(' ')}`,
    );
  }
  // Wrangler は、`class_name` のクラスを、worker.js の export から探す（なければ、デプロイが通らない）
  if (!/export\s*\{[^}]*\bRoomDurableObject\b[^}]*\}/.test(code)) {
    throw new Error('worker.js が、RoomDurableObject（共同回答の部屋）を export していません');
  }
  const { names, text } = licensesOf(Object.keys(result.metafile.inputs));
  fs.writeFileSync(path.join(outDir, 'THIRD-PARTY-LICENSES.txt'), text);
  return names;
}

/** 管理画面（admin.html・admin.css・admin.js）。ソースがなければ、失敗（ホスト型の管理画面は、必須） */
export async function buildAdmin(publicDir: string): Promise<void> {
  for (const name of ['admin.html', 'admin.css']) {
    fs.copyFileSync(need(path.join(adminSrc, name), `src/host-admin/${name}`), path.join(publicDir, name));
  }
  await build({
    entryPoints: [need(path.join(adminSrc, 'main.ts'), 'src/host-admin/main.ts')],
    outfile: path.join(publicDir, 'admin.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    logLevel: 'silent',
    absWorkingDir: appDir,
  });
}

export async function buildHost(outDir: string): Promise<string[]> {
  const publicDir = path.join(outDir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  const names = await bundleWorker(outDir);
  fs.copyFileSync(path.join(hostSrc, 'schema.sql'), path.join(outDir, 'schema.sql'));
  fs.copyFileSync(path.join(hostSrc, 'wrangler.template.jsonc'), path.join(outDir, 'wrangler.template.jsonc'));
  for (const name of ['app.html', 'mermaid.min.js']) {
    fs.copyFileSync(need(path.join(webPublic, name), '先に pnpm run build:web'), path.join(publicDir, name));
  }
  await buildAdmin(publicDir);
  return names;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = outdirArg(process.argv.slice(2));
  const names = await buildHost(outDir);
  console.log(`ビルドしました：${outDir}\nバンドル：${names.join('、')}`);
}

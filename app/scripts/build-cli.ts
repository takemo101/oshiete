// CLI のビルド：`src/cli/main.ts` を、依存を含めて 1 つのファイルにバンドルし、`skills/oshiete/` に置く。
//   - oshiete.js                  CLI の入口（CJS・`#!/usr/bin/env node`・node22。`node oshiete.js` で動く。利用者の環境に、npm install は要らない）
//   - THIRD-PARTY-LICENSES.txt    バンドルに入った依存のライセンス
// 画面（public/app.html・mermaid.min.js）は、build-web.ts が作る。oshiete.js は、自分の横の public/ を読む。
// 使い方：`pnpm run build:cli`（既定の出力先は skills/oshiete/）。`--outdir <dir>` で、出力先を変える（テストは、/tmp に出す）。
// ビルドしたものは、コミットする。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
export const skillDir = path.resolve(appDir, '..', 'skills', 'oshiete');

/** 版：ルートの package.json の `version` が正本。実行時にファイルを読まない（配布した 1 ファイルで動くこと）ので、ビルドのとき、`__OSHIETE_VERSION__` に埋め込む */
export function readVersion(): string {
  const file = path.resolve(appDir, '..', 'package.json');
  const v = (JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: unknown }).version;
  if (typeof v !== 'string' || !/^\d+\.\d+\.\d+/.test(v))
    throw new Error(`${file} の version が、x.y.z の形ではありません`);
  return v;
}

/** バンドルして、outDir に、oshiete.js・THIRD-PARTY-LICENSES.txt を書く。バンドルに入った npm のパッケージ名を返す */
export async function bundle(outDir: string): Promise<string[]> {
  fs.mkdirSync(outDir, { recursive: true });
  const result = await build({
    entryPoints: { oshiete: 'src/cli/main.ts' },
    outdir: outDir,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    legalComments: 'none',
    logLevel: 'silent',
    metafile: true,
    absWorkingDir: appDir,
    banner: { js: '#!/usr/bin/env node' },
    define: { __OSHIETE_VERSION__: JSON.stringify(readVersion()) },
  });
  fs.chmodSync(path.join(outDir, 'oshiete.js'), 0o755);

  // バンドルに入った npm のパッケージ（node_modules/<名前>）を集めて、ライセンスを添える
  const packages = new Map<string, string>();
  for (const input of Object.keys(result.metafile.inputs)) {
    // pnpm は、node_modules/.pnpm/<名前@版>/node_modules/<名前>/ に置く。最後の node_modules/ の次が、パッケージ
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
    // ライセンスのファイルがないパッケージは、package.json の license（SPDX の識別子）を書く
    const text = file
      ? fs.readFileSync(path.join(dir, file), 'utf8').trim()
      : `ライセンス：${pkg.license ?? '（不明）'}（パッケージに、全文のファイルがない。package.json の license）`;
    sections.push(`## ${name} ${pkg.version ?? ''}\n\n${text}\n`);
  }
  fs.writeFileSync(
    path.join(outDir, 'THIRD-PARTY-LICENSES.txt'),
    `oshiete.js にバンドルした依存のライセンス（ビルドのたびに、生成する）\n\n${sections.join('\n')}`,
  );
  return [...packages.keys()];
}

/** `--outdir <dir>`・`--outdir=<dir>` */
function outdirArg(argv: readonly string[]): string {
  const i = argv.findIndex((a) => a === '--outdir' || a.startsWith('--outdir='));
  if (i < 0) return skillDir;
  const a = argv[i] ?? '';
  const value = a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv[i + 1];
  if (!value) throw new Error('--outdir には、出力先のディレクトリが必要です');
  return path.resolve(process.cwd(), value);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = outdirArg(process.argv.slice(2));
  const names = await bundle(outDir);
  console.log(`ビルドしました：${outDir}\nバンドル：${names.join('、')}`);
}

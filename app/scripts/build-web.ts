// 画面（src/web）を、1 つの `app.html`（JS・CSS を埋め込んだ「雛形」）にビルドして、mermaid を並べる。
//   pnpm exec tsx scripts/build-web.ts [--outdir <dir>]
// 既定の出力は skills/oshiete/public/。**試すときは `--outdir /tmp/…` を付ける**。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultOutDir = path.join(appDir, '..', 'skills', 'oshiete', 'public');
const MERMAID_FILES = [
  { from: path.join('dist', 'mermaid.min.js'), to: 'mermaid.min.js' },
  { from: 'LICENSE', to: 'mermaid.LICENSE' },
] as const;

function outDirFromArgs(args: readonly string[]): string {
  const at = args.indexOf('--outdir');
  if (at < 0) return defaultOutDir;
  const dir = args[at + 1];
  if (!dir) throw new Error('--outdir に、出力先のディレクトリを指定してください');
  return path.resolve(dir);
}

const outDir = outDirFromArgs(process.argv.slice(2));
fs.mkdirSync(outDir, { recursive: true });

await build({
  configFile: path.join(appDir, 'vite.config.ts'),
  logLevel: 'warn',
  build: { outDir, emptyOutDir: false },
});

const mermaidDir = path.join(appDir, 'node_modules', 'mermaid');
for (const file of MERMAID_FILES) fs.copyFileSync(path.join(mermaidDir, file.from), path.join(outDir, file.to));

// 画面（app.html）に埋め込まれた依存のライセンス（mermaid は、別ファイル mermaid.LICENSE）。依存を足したら、ここにも足す
const BUNDLED_PACKAGES = ['react', 'react-dom', 'scheduler', 'zustand', 'marked', 'dompurify', 'zod'] as const;

function licenseText(name: string): string {
  const dir = path.join(appDir, 'node_modules', name);
  const real = fs.realpathSync(dir);
  const pkg = JSON.parse(fs.readFileSync(path.join(real, 'package.json'), 'utf8')) as {
    version?: string;
    license?: string;
  };
  const file = fs.readdirSync(real).find((f) => /^(licen[sc]e|copying)/i.test(f));
  const body = file
    ? fs.readFileSync(path.join(real, file), 'utf8').trim()
    : `（ライセンスのファイルが見つかりません。package.json の license: ${pkg.license ?? '不明'}）`;
  return `## ${name} ${pkg.version ?? ''}\n\n${body}\n`;
}

function schedulerDir(): string {
  // scheduler は react-dom の依存（pnpm では、react-dom の隣）。直接の依存ではないので、react-dom の位置から探す
  return path.join(fs.realpathSync(path.join(appDir, 'node_modules', 'react-dom')), '..', 'scheduler');
}

const sections = BUNDLED_PACKAGES.map((name) => {
  if (name !== 'scheduler') return licenseText(name);
  const dir = schedulerDir();
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version?: string };
  const file = fs.readdirSync(dir).find((f) => /^licen[sc]e/i.test(f));
  return `## scheduler ${pkg.version ?? ''}\n\n${file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : '（ライセンスのファイルが見つかりません）'}\n`;
});
fs.writeFileSync(
  path.join(outDir, 'THIRD-PARTY-LICENSES.txt'),
  `app.html に埋め込んだ依存のライセンス（ビルドのたびに、生成する。mermaid は mermaid.LICENSE）\n\n${sections.join('\n')}`,
);

console.log(`画面をビルドしました: ${path.join(outDir, 'app.html')}`);

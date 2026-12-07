// e2e の道具：画面（app.html の雛形）を /tmp にビルドし、定義を埋めて、開ける HTML にする。
// CLI の `build` と同じ置換（関数で置換・`<` を \u003c に）を、テスト用に、小さく再現する。**skills/oshiete/public/ は、書き換えない**。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashSurvey, stripForCustomer, usesMermaid } from '../../src/shared';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const EXAMPLES = path.join(appDir, '..', 'skills', 'oshiete', 'examples');

export const readExample = (name: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(EXAMPLES, name), 'utf8'));

/** 画面をビルドして、`outDir`（/tmp）に出す */
export function buildApp(outDir: string): void {
  execFileSync('pnpm', ['exec', 'tsx', 'scripts/build-web.ts', '--outdir', outDir], { cwd: appDir, stdio: 'pipe' });
}

const json = (v: unknown): string => JSON.stringify(v).replaceAll('<', '\\u003c');

export interface PageOptions {
  /** サーバーのとき：AI モード `{session, api}`・ホスト型 `{session, api, mode: 'host', share, deadline}` */
  readonly live?: {
    readonly session: string;
    readonly api: string;
    readonly mode?: 'ai' | 'host';
    readonly share?: 'distribute' | 'collaborate';
    readonly deadline?: string | null;
    readonly respondent?: { readonly kind: 'invite'; readonly name: string } | { readonly kind: 'anonymous' };
  };
  readonly prefill?: unknown;
  /** mermaid を読み込む URL（既定：同じ場所の mermaid.min.js。AI モードでは、画面がサーバーから読む） */
  readonly mermaidSrc?: string;
}

/** 雛形のプレースホルダを置き換えた HTML */
export function pageHtml(outDir: string, survey: Record<string, unknown>, options: PageOptions = {}): string {
  const template = fs.readFileSync(path.join(outDir, 'app.html'), 'utf8');
  const meta = {
    hash: hashSurvey(survey),
    built: new Date().toISOString(),
    ...(options.prefill ? { prefill: options.prefill } : {}),
  };
  const mermaid =
    usesMermaid(survey) && !options.live ? `<script src="${options.mermaidSrc ?? 'mermaid.min.js'}"></script>` : '';
  return template
    .replace('__TITLE__', () => String(survey.title ?? ''))
    .replace('__SURVEY_JSON__', () => json(stripForCustomer(survey)))
    .replace('__META_JSON__', () => json(meta))
    .replace('__LIVE_JSON__', () => json(options.live ?? null))
    .replace('__MERMAID__', () => mermaid);
}

/** HTML を書き出して、`file://` の URL を返す */
export function writePage(
  outDir: string,
  name: string,
  survey: Record<string, unknown>,
  options?: PageOptions,
): string {
  const file = path.join(outDir, `${name}.html`);
  fs.writeFileSync(file, pageHtml(outDir, survey, options));
  return `file://${file}`;
}

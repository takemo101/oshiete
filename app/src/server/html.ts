// 単体 HTML の組み立て：`public/app.html`（画面の雛形）のプレースホルダを、1 回の走査で、関数で置き換える（`$` の特殊展開を避ける）。
// `build`（オフライン）と、AI モードのサーバー（`GET /s/:session`）が、同じ関数を使う。
//
//   __TITLE__        HTML エスケープした題
//   __SURVEY_JSON__  顧客向けの定義（AI 専用のキーを除いた、画像は data URI の定義）。`<` を `\u003c` にして埋める
//   __META_JSON__    {"hash": 顧客に見える内容のハッシュ, "built": ISO, "prefill"?: 回答}
//   __LIVE_JSON__    オフライン: `null`。AI モード: {"session":"id","api":"/api/s/id"}
//   __MERMAID__      mermaid を使う定義の、オフライン HTML だけ：`<script>` で同梱（AI モードは、サーバーの /vendor/mermaid.min.js を、画面が読む）
import fs from 'node:fs';
import path from 'node:path';
import { type SurveyJson, stripForCustomer } from '../shared';
import { errnoOf } from './files';

export const PLACEHOLDERS = ['__TITLE__', '__SURVEY_JSON__', '__META_JSON__', '__LIVE_JSON__', '__MERMAID__'] as const;
const PLACEHOLDER_RE = new RegExp(PLACEHOLDERS.join('|'), 'g');

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** `<script type="application/json">` に、安全に入れる JSON（`<` を \u003c にする） */
export const jsonForHtml = (v: unknown): string =>
  JSON.stringify(v)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error(`${file} を読めません: ${errnoOf(e) === 'ENOENT' ? 'ファイルがありません' : (e as Error).message}`);
  }
}

/** 画面の雛形（`public/app.html`）を読む。プレースホルダが足りなければ、投げる */
export function loadTemplate(publicDir: string): string {
  const file = path.join(publicDir, 'app.html');
  const template = readText(file);
  for (const p of PLACEHOLDERS) {
    if (!template.includes(p)) throw new Error(`${file} に ${p} がありません`);
  }
  return template;
}

/** mermaid（同梱の大きな JS）を `<script>` にする。中の `</script` は、`<\/script` にする（JS の文字列・正規表現の中では、同じ意味） */
export function loadMermaidTag(publicDir: string): string {
  const text = readText(path.join(publicDir, 'mermaid.min.js')).replace(/<\/script/gi, (m) => `<\\${m.slice(1)}`);
  return `<script>${text}</script>`;
}

export interface PageMeta {
  readonly hash: string;
  readonly built: string;
  readonly prefill?: unknown;
}

export interface PageInput {
  readonly template: string;
  /** 定義（画像は埋め込み済み）。AI 専用のキーは、ここで取り除く */
  readonly survey: SurveyJson;
  readonly meta: PageMeta;
  /** AI モードのとき */
  readonly live: { readonly session: string; readonly api: string } | null;
  /** `loadMermaidTag` の結果（オフラインで、mermaid を使うときだけ） */
  readonly mermaid?: string;
}

export function renderHtml(input: PageInput): string {
  const title = typeof input.survey.title === 'string' ? input.survey.title : '';
  const values: Readonly<Record<string, string>> = {
    __TITLE__: escapeHtml(title),
    __SURVEY_JSON__: jsonForHtml(stripForCustomer(input.survey)),
    __META_JSON__: jsonForHtml(input.meta),
    __LIVE_JSON__: input.live ? jsonForHtml(input.live) : 'null',
    __MERMAID__: input.mermaid ?? '',
  };
  return input.template.replace(PLACEHOLDER_RE, (m) => values[m] ?? m);
}

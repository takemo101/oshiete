// 単体 HTML の組み立て（純粋）：`app.html`（画面の雛形）のプレースホルダを、1 回の走査で、関数で置き換える（`$` の特殊展開を避ける）。
// `build`（オフライン）・AI モードのサーバー（`GET /s/:session`）・ホスト型（`GET /s/:id`）が、同じ関数を使う。
//
//   __TITLE__        HTML エスケープした題
//   __SURVEY_JSON__  顧客向けの定義（AI 専用のキーを除いた、画像は data URI の定義）。`<` を `\u003c` にして埋める
//   __META_JSON__    {"hash": 顧客に見える内容のハッシュ, "built": ISO, "prefill"?: 回答}
//   __LIVE_JSON__    オフライン: `null`。AI モード: {"session","api"}。ホスト型: {"session","api","mode":"host","share","deadline"}
//   __MERMAID__      mermaid を使う定義の、オフライン HTML だけ：`<script>` で同梱（サーバーの画面は、/vendor/mermaid.min.js を読む）
import { stripForCustomer } from '../survey';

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

/** 雛形に足りないプレースホルダ（なければ undefined） */
export const missingPlaceholder = (template: string): string | undefined =>
  PLACEHOLDERS.find((p) => !template.includes(p));

export interface PageMeta {
  readonly hash: string;
  readonly built: string;
  readonly prefill?: unknown;
}

/** 画面がつなぐサーバー（`#oshiete-live`） */
export type PageLive =
  | { readonly session: string; readonly api: string }
  | {
      readonly session: string;
      readonly api: string;
      readonly mode: 'host';
      readonly share: 'distribute' | 'collaborate';
      /** 締め切り（ISO 8601）。なければ null */
      readonly deadline: string | null;
    };

export interface PageInput {
  readonly template: string;
  /** 定義（画像は埋め込み済み）。AI 専用のキーは、ここで取り除く */
  readonly survey: unknown;
  readonly meta: PageMeta;
  /** サーバーの画面のとき。オフラインは null */
  readonly live: PageLive | null;
  /** `loadMermaidTag` の結果（オフラインで、mermaid を使うときだけ） */
  readonly mermaid?: string;
}

export function renderHtml(input: PageInput): string {
  const customer = stripForCustomer(input.survey);
  const values: Readonly<Record<string, string>> = {
    __TITLE__: escapeHtml(typeof customer.title === 'string' ? customer.title : ''),
    __SURVEY_JSON__: jsonForHtml(customer),
    __META_JSON__: jsonForHtml(input.meta),
    __LIVE_JSON__: input.live ? jsonForHtml(input.live) : 'null',
    __MERMAID__: input.mermaid ?? '',
  };
  return input.template.replace(PLACEHOLDER_RE, (m) => values[m] ?? m);
}

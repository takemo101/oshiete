// compare の `html` ブロックを入れる、`<iframe srcdoc>` の中身。AI が書いた HTML は、非信頼のデータ：
// iframe は `sandbox=""`（スクリプト・フォーム・ポップアップ・同一オリジンを、すべて許さない）、中身は CSP で、外への通信を許さない。
// この隔離を緩めない（`allow-scripts`・`allow-same-origin` を足さない。AGENTS.md の「安全とプライバシー」）。

const HTML_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";

const HTML_HEIGHT = { min: 120, max: 900, fallback: 280 } as const;

/** 枠の高さ（px）：`block.height` を 120〜900 に収める。省略は 280 */
export const htmlHeightOf = (height: number | undefined): number =>
  Math.min(HTML_HEIGHT.max, Math.max(HTML_HEIGHT.min, Math.round(height ?? HTML_HEIGHT.fallback)));

// - `<base target="_blank">`：リンクを押しても、枠の中が、外のページに変わらない（sandbox がポップアップを許さないので、何も起きない）
// - 余白 0・高さ 100%：`height:100%` を使うモックが、枠いっぱいに広がる
const HEAD = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_CSP}"><base target="_blank"><style>html,body{margin:0;height:100%}</style>`;

/** srcdoc の全文。CSP の meta は、中身より前に置く */
export const htmlDocument = (content: string): string =>
  `<!doctype html><html><head>${HEAD}</head><body>${content}</body></html>`;

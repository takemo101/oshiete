// Markdown → 安全な HTML 文字列（marked で作り、DOMPurify で、許可したタグ・属性だけを通す）。
// - 生の HTML は、タグにせず、文字として出す（`<script>`・`on*`・`javascript:` は出ない。旧 md.js と同じ方針）。
// - 画像は `data:image/*` と http(s) だけ。リンクは http(s)・mailto だけ。
// - ```mermaid は `<div class="md-diagram" data-src="…">`（Md が、中に MermaidView を出して、SVG にする）。
// - ```drawio は `<div class="md-diagram md-diagram-drawio" data-src="…">`（同じく、中に DrawioView）。XML は、`data-src` の中の文字（属性値）：DOMPurify の許可は、増やさない。
import DOMPurify, { type DOMPurify as Purifier } from 'dompurify';
import { Marked, Renderer, type Tokens } from 'marked';

const IMAGE_SRC = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml)[;,]/i;
const HTTP_URL = /^https?:\/\/\S+$/i;
const LINK_URL = /^(?:https?:\/\/\S+|mailto:\S+)$/i;

/** 画像として出してよい src（`data:image/(png|jpeg|gif|webp|svg+xml)` と http/https だけ） */
export const isSafeImageSrc = (src: unknown): src is string =>
  typeof src === 'string' && (IMAGE_SRC.test(src) || HTTP_URL.test(src));

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

const ALERTS = {
  NOTE: { cls: 'note', title: 'ノート' },
  TIP: { cls: 'tip', title: 'ヒント' },
  IMPORTANT: { cls: 'important', title: '重要' },
  WARNING: { cls: 'warning', title: '注意' },
  CAUTION: { cls: 'caution', title: '警告' },
} as const;
type AlertKind = keyof typeof ALERTS;
const isAlertKind = (s: string): s is AlertKind => s in ALERTS;

const ALERT_HEAD = /^ {0,3}>[ \t]?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;
const QUOTE_LINE = /^ {0,3}>/;

/** `> [!NOTE]` で始まる引用を、アラートのブロックにする */
const alertExtension = {
  name: 'alert',
  level: 'block' as const,
  start(src: string) {
    return /^ {0,3}>[ \t]?\[!/m.exec(src)?.index;
  },
  tokenizer(this: { lexer: { blockTokens(src: string): Tokens.Generic[] } }, src: string) {
    const head = ALERT_HEAD.exec(src);
    const kind = head?.[1]?.toUpperCase();
    if (!kind || !isAlertKind(kind)) return undefined;
    const taken: string[] = [];
    for (const line of src.split('\n')) {
      if (!QUOTE_LINE.test(line)) break;
      taken.push(line);
    }
    const body = taken
      .slice(1)
      .map((l) => l.replace(/^ {0,3}> ?/, ''))
      .join('\n');
    return { type: 'alert', raw: taken.join('\n'), kind, tokens: this.lexer.blockTokens(body) };
  },
  renderer(this: { parser: { parse(tokens: Tokens.Generic[]): string } }, token: Tokens.Generic) {
    const alert = isAlertKind(token.kind) ? ALERTS[token.kind] : ALERTS.NOTE;
    const inner = this.parser.parse(token.tokens ?? []);
    return `<div class="md-alert md-alert-${alert.cls}"><div class="md-alert-title">${alert.title}</div>${inner}</div>\n`;
  },
};

const renderer = {
  heading(this: Renderer, { tokens, depth }: Tokens.Heading): string {
    const level = Math.min(depth + 2, 6); // # → h3（画面の見出しの下に入る）
    return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
  },
  code({ text, lang }: Tokens.Code): string {
    const name = (lang ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (name === 'mermaid') return `<div class="md-diagram" data-src="${escapeHtml(text)}"></div>\n`;
    if (name === 'drawio') return `<div class="md-diagram md-diagram-drawio" data-src="${escapeHtml(text)}"></div>\n`;
    const cls = /^[\w+#.-]{1,30}$/.test(name) ? ` class="language-${name}"` : '';
    return `<pre class="md-code"><code${cls}>${escapeHtml(text)}</code></pre>\n`;
  },
  html(token: Tokens.HTML | Tokens.Tag): string {
    const text = escapeHtml(token.text);
    return token.type === 'html' && token.block ? `<p>${text.trim()}</p>\n` : text;
  },
  image({ href, text }: Tokens.Image): string {
    if (!isSafeImageSrc(href)) return escapeHtml(`![${text}](${href})`);
    // 「拡大表示」ボタンの置き場（`.md-fig-slot`）は、`Md` が、React の部品を差す
    return `<span class="md-fig"><img class="md-img" loading="lazy" title="押すと拡大します" alt="${escapeHtml(text || '画像')}" src="${escapeHtml(href)}"><span class="md-fig-slot"></span></span>`;
  },
  link(this: Renderer, { href, tokens }: Tokens.Link): string {
    const inner = this.parser.parseInline(tokens);
    if (!LINK_URL.test(href)) return inner;
    return `<a href="${escapeHtml(href)}">${inner}</a>`;
  },
  table(this: Renderer, token: Tokens.Table): string {
    return `<div class="md-table-wrap">${Renderer.prototype.table.call(this, token)}</div>\n`;
  },
};

const marked = new Marked({ gfm: true, breaks: true, extensions: [alertExtension], renderer });

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'em',
  'del',
  'code',
  'pre',
  'a',
  'img',
  'span',
  'ul',
  'ol',
  'li',
  'input',
  'blockquote',
  'hr',
  'h3',
  'h4',
  'h5',
  'h6',
  'div',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
];
const ALLOWED_ATTR = [
  'class',
  'href',
  'target',
  'rel',
  'src',
  'alt',
  'title',
  'loading',
  'tabindex',
  'role',
  'data-src',
  'align',
  'start',
  'type',
  'disabled',
  'checked',
];

let purifier: Purifier | null = null;

function getPurifier(): Purifier {
  if (purifier) return purifier;
  const p = DOMPurify(window);
  p.addHook('afterSanitizeAttributes', (node) => {
    if (node instanceof HTMLImageElement && !isSafeImageSrc(node.getAttribute('src'))) node.remove();
    else if (node instanceof HTMLAnchorElement) {
      if (LINK_URL.test(node.getAttribute('href') ?? '')) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      } else {
        node.removeAttribute('href');
      }
    } else if (node instanceof HTMLLIElement && node.firstElementChild instanceof HTMLInputElement) {
      node.classList.add('md-task');
    }
  });
  purifier = p;
  return p;
}

const sanitize = (html: string): string =>
  getPurifier().sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    // mermaid の記述（`A-->B`）を持つ data-src を、属性ごと消さないために切る。生の HTML は、marked の段階で、文字に直している
    SAFE_FOR_XML: false,
  });

const normalize = (src: string): string => src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replaceAll('\u0000', '');

/**
 * Markdown を、安全な HTML にする。`inline: true` は、ブロックを作らず、インラインだけ（質問文・選択肢の説明用）。
 */
export function renderMarkdown(src: string | null | undefined, opts?: { readonly inline?: boolean }): string {
  if (src == null) return '';
  const text = normalize(String(src));
  if (!text.trim()) return '';
  if (opts?.inline) return sanitize(marked.parseInline(text.trim().replace(/\s*\n\s*/g, ' ')) as string);
  return sanitize(marked.parse(text) as string);
}

/** 画面に見出し・強調の印を出すとき用：Markdown の記号を外した文字（確認画面の質問文など） */
export const plainText = (md: string): string => md.replace(/[*_`~]|\[([^\]]*)\]\([^)]*\)/g, '$1');

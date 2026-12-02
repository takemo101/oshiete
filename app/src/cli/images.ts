// 定義の中の画像を、data URI に埋め込む（`build`・`open`・`apply`）。ファイルを読むので、cli/ に置く（shared は、純粋）。
// 対象：Markdown の `![alt](相対パス)`（コードブロック・インラインコードの中は除く）・選択肢の `image`・compare の `preview[].src`（image ブロック）。
// 警告：http(s) の画像（オフラインで開く相手に、表示されない）・html ブロックの `<img src>`（`sandbox` の枠は、data: の画像だけ表示する）。
import fs from 'node:fs';
import path from 'node:path';
import { isAiOnlyKey } from '../shared';

/** 1 枚が、これを超えると警告 */
export const IMAGE_WARN_BYTES = 1.5 * 1024 * 1024;
/** 画像の合計が、これを超えるとエラー */
export const IMAGE_TOTAL_MAX_BYTES = 8 * 1024 * 1024;

const MIME: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

/** 画像の対象にしないキー：顧客に渡らないキー（stripForCustomer と同じ）と、id・showIf */
const isSkippedKey = (key: string): boolean => isAiOnlyKey(key) || key === 'id' || key === 'showIf';
/** プレビューの、html・mermaid・code ブロックの本文は、Markdown ではない */
const RAW_BLOCK_TYPES: readonly string[] = ['html', 'mermaid', 'code'];
const RAW_BLOCK_KEYS: readonly string[] = ['content', 'code'];

type JsonObject = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);

/* ---------- Markdown の中の画像 ---------- */

const IMG_RE = /!\[([^\]\n]*)\]\(\s*(<[^>\n]*>|[^)\s]+)((?:\s+(?:"[^"\n]*"|'[^'\n]*'))?)\s*\)/g;

type RefMapper = (ref: string) => string | undefined;

/** 行の、インラインコード（`...`）の外にある画像だけを、fn で置き換える */
function mapOutsideInlineCode(line: string, fn: RefMapper): string {
  const parts: [string, boolean][] = [];
  let i = 0;
  let last = 0;
  while (i < line.length) {
    if (line[i] !== '`') {
      i++;
      continue;
    }
    let j = i;
    while (line[j] === '`') j++;
    const run = j - i;
    let k = j;
    let close = -1;
    while (k < line.length) {
      if (line[k] !== '`') {
        k++;
        continue;
      }
      let l = k;
      while (line[l] === '`') l++;
      if (l - k === run) {
        close = l;
        break;
      }
      k = l;
    }
    if (close < 0) {
      i = j;
      continue;
    }
    parts.push([line.slice(last, i), false], [line.slice(i, close), true]);
    last = i = close;
  }
  parts.push([line.slice(last), false]);
  return parts
    .map(([text, code]) =>
      code
        ? text
        : text.replace(IMG_RE, (whole, alt: string, src: string, title: string) => {
            const ref = src.startsWith('<') ? src.slice(1, -1) : src;
            const next = fn(ref);
            return next === undefined ? whole : `![${alt}](${next}${title})`;
          }),
    )
    .join('');
}

/** Markdown の画像の参照先を、fn(ref) → 新しい参照先（変えないなら undefined）で置き換える。コードブロックの中は触らない */
export function mapMarkdownImages(src: string, fn: RefMapper): string {
  if (!src.includes('![')) return src;
  const lines = src.split('\n');
  let fence: { ch: string; len: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    const mark = open?.[1];
    if (fence) {
      if (mark && mark[0] === fence.ch && mark.length >= fence.len && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      continue;
    }
    if (mark) {
      fence = { ch: mark[0] ?? '`', len: mark.length };
      continue;
    }
    lines[i] = mapOutsideInlineCode(line, fn);
  }
  return lines.join('\n');
}

type PathMapper = (ref: string, where: string) => string | undefined;

/**
 * 定義の中の画像の参照先を、fn(ref, 場所) → 新しい参照先（変えないなら undefined）で置き換えた複製を返す。
 * AI 専用のキー・id・showIf・`_` で始まるキーの中は、見ない。
 */
export function mapImageRefs(value: unknown, fn: PathMapper): unknown {
  const visit = (v: unknown, where: string, key: string | undefined): unknown => {
    if (typeof v === 'string')
      return key === 'image' ? (fn(v, where) ?? v) : mapMarkdownImages(v, (ref) => fn(ref, where));
    if (Array.isArray(v)) return v.map((x, i) => visit(x, `${where}[${i}]`, key));
    if (!isObject(v)) return v;
    const rawBlock = typeof v.type === 'string' && RAW_BLOCK_TYPES.includes(v.type);
    const imageBlock = v.type === 'image';
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => {
        const at = where ? `${where}.${k}` : k;
        if (isSkippedKey(k) || (rawBlock && RAW_BLOCK_KEYS.includes(k))) return [k, x];
        if (imageBlock && k === 'src' && typeof x === 'string') return [k, fn(x, at) ?? x];
        return [k, visit(x, at, k)];
      }),
    );
  };
  return visit(value, '', undefined);
}

const REMOTE_RE = /^(https?:)?\/\//i;
const SCHEME_RE = /^[a-z][a-z0-9+.-]+:/i;

/** 画像の参照先が、ローカルのファイル（相対パス）か。data URI・http(s)・その他のスキームは、違う */
export function isLocalRef(ref: string): boolean {
  const r = ref.trim();
  return (
    r !== '' &&
    !r.startsWith('data:') &&
    !r.startsWith('#') &&
    !REMOTE_RE.test(r) &&
    !(SCHEME_RE.test(r) && !/^[a-z]:[\\/]/i.test(r))
  );
}

const short = (s: string): string => (s.length > 80 ? `${s.slice(0, 77)}…` : s);

/** 画像として読めるか（拡張子と、先頭のバイト） */
function looksLikeImage(ext: string, buf: Buffer): boolean {
  const latin = (a: number, b: number): string => buf.subarray(a, b).toString('latin1');
  switch (ext) {
    case 'png':
      return buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    case 'jpg':
    case 'jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8;
    case 'gif':
      return latin(0, 3) === 'GIF';
    case 'webp':
      return latin(0, 4) === 'RIFF' && latin(8, 12) === 'WEBP';
    case 'svg':
      return /<svg[\s>]/i.test(buf.subarray(0, 4096).toString('utf8'));
    default:
      return false;
  }
}

export interface EmbeddedImage {
  /** 定義の中の場所 */
  readonly path: string;
  readonly ref: string;
  readonly file: string;
  readonly bytes: number;
}

export interface Embedded<T> {
  /** 埋め込み後の複製。errors があるときは、使わない */
  readonly value: T;
  readonly errors: string[];
  readonly warnings: string[];
  readonly images: EmbeddedImage[];
  readonly totalBytes: number;
}

/** ローカルの画像ファイル（`?`・`#` を除いた名前と、%XX を戻した名前の順に探す） */
function locate(baseDir: string, ref: string): string | undefined {
  const clean = ref.split(/[?#]/)[0] ?? ref;
  const candidates = [clean];
  try {
    const dec = decodeURIComponent(clean);
    if (dec !== clean) candidates.push(dec);
  } catch {
    // 壊れた %XX は、そのままの名前だけを探す
  }
  for (const c of candidates) {
    const abs = path.resolve(baseDir, c);
    try {
      if (fs.statSync(abs).isFile()) return abs;
    } catch {
      // 次の候補へ
    }
  }
  return undefined;
}

/**
 * 定義の、ローカルの画像を、data URI にする（baseDir が基準）。ファイルがない・形式が違う・画像でない・合計 8MB 超は、errors。
 * http(s) の画像は、警告（そのままにする）。
 */
export function embedImages<T extends JsonObject>(value: T, baseDir: string): Embedded<T> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const images: EmbeddedImage[] = [];
  const cache = new Map<string, { uri: string; bytes: number }>();
  let totalBytes = 0;

  const resolveRef: PathMapper = (ref, where) => {
    const r = ref.trim();
    if (!r || r.startsWith('data:') || r.startsWith('#')) return undefined;
    if (REMOTE_RE.test(r)) {
      warnings.push(`${where}: http(s) の画像です（オフラインで開く相手には、表示されません）: ${short(r)}`);
      return undefined;
    }
    if (!isLocalRef(r)) {
      warnings.push(`${where}: 対応していない画像の参照です（そのままにします）: ${short(r)}`);
      return undefined;
    }
    const file = locate(baseDir, r);
    if (file === undefined) {
      errors.push(`${where}: 画像が見つかりません: ${short(r)}（${path.resolve(baseDir, r.split(/[?#]/)[0] ?? r)}）`);
      return undefined;
    }
    const ext = path.extname(file).slice(1).toLowerCase();
    const mime = MIME[ext];
    if (mime === undefined) {
      errors.push(`${where}: 対応していない画像の形式です（png / jpeg / gif / webp / svg）: ${short(r)}`);
      return undefined;
    }
    let hit = cache.get(file);
    if (!hit) {
      const buf = fs.readFileSync(file);
      if (!looksLikeImage(ext, buf)) {
        errors.push(`${where}: 画像として読めません（拡張子と、中身が合っていません）: ${short(r)}`);
        return undefined;
      }
      if (buf.length > IMAGE_WARN_BYTES) {
        warnings.push(
          `${where}: 画像が大きいです（${(buf.length / 1024 / 1024).toFixed(1)}MB）。1.5MB 以内に縮小すると、HTML が軽くなります: ${short(r)}`,
        );
      }
      hit = { uri: `data:${mime};base64,${buf.toString('base64')}`, bytes: buf.length };
      cache.set(file, hit);
    }
    totalBytes += hit.bytes;
    images.push({ path: where, ref: r, file, bytes: hit.bytes });
    return hit.uri;
  };

  // mapImageRefs は、同じ形の複製を返す（オブジェクトのキーと、配列の並びを変えない）
  const mapped = mapImageRefs(value, resolveRef) as T;
  if (totalBytes > IMAGE_TOTAL_MAX_BYTES) {
    errors.push(
      `画像の合計が大きすぎます（${(totalBytes / 1024 / 1024).toFixed(1)}MB。上限は 8MB です）。画像を縮小するか、減らしてください`,
    );
  }
  return { value: mapped, errors, warnings, images, totalBytes };
}

/** html ブロック（compare のプレビュー）の `<img src>`：`sandbox` の枠は、data: の画像だけ表示する。それ以外は、警告 */
export function htmlBlockWarnings(value: unknown): string[] {
  const warnings: string[] = [];
  const visit = (v: unknown, where: string): void => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => {
        visit(x, `${where}[${i}]`);
      });
      return;
    }
    if (!isObject(v)) return;
    if (v.type === 'html' && typeof v.content === 'string') {
      for (const m of v.content.matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
        const src = (m[1] ?? m[2] ?? '').trim();
        if (src.startsWith('data:')) continue;
        warnings.push(
          `${where}.content: html ブロックの <img src="${short(src)}"> は、表示されません（相対パス・http(s) の画像は使えません）。data URI にするか、image ブロックを使ってください`,
        );
      }
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      if (!isSkippedKey(k)) visit(x, where ? `${where}.${k}` : k);
    }
  };
  visit(value, '');
  return warnings;
}

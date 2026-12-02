// 図（SVG）の拡大表示用の複製：押された SVG を `cloneNode(true)` で複製し（無害化済みの DOM のコピー。HTML を文字列から作らない）、
// 複製の id に接頭辞を付けて、参照（`url(#…)`・`href="#…"`・`<style>` の `#id` 選択子）も書き換える。
// 同じ id を同じ文書に 2 つ置くと、`url(#…)` が元を指す（矢印・グラデーションが、元の描き直しで消える）。mermaid は、`<style>` の中で、ルートの id（`#mmd5 …`）で絞っている：選択子も書き換える。
import type { Size } from './zoom-math';

/** 複製の id の接頭辞 */
export const ZOOM_ID_PREFIX = 'zoom-';

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * svg を複製して、id に接頭辞を付ける。元の svg は、変えない。
 * 書き換えるもの：id・`url(#id)`（どの属性でも。style 属性も）・`href`／`xlink:href` の `#id`・`aria-labelledby`／`aria-describedby`・`<style>` の `#id`
 */
export function cloneSvgForZoom(src: SVGSVGElement, prefix: string = ZOOM_ID_PREFIX): SVGSVGElement {
  const clone = src.cloneNode(true);
  if (!(clone instanceof SVGSVGElement)) throw new TypeError('svg の複製が、svg ではありません');
  const all: Element[] = [clone, ...clone.querySelectorAll('*')];
  const ids = [...new Set(all.map((e) => e.getAttribute('id')).filter((v): v is string => !!v))];
  if (ids.length === 0) return clone;
  // 長い id から（`a-b` が `a` に、先に、当たらないように）
  const alternatives = ids
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|');
  const urlRe = new RegExp(`url\\(\\s*(['"]?)#(${alternatives})\\1\\s*\\)`, 'g');
  const selectorRe = new RegExp(`#(${alternatives})(?![\\w-])`, 'g');
  const known = new Set(ids);
  const rewriteUrls = (text: string): string =>
    text.replace(urlRe, (_m, quote: string, id: string) => `url(${quote}#${prefix}${id}${quote})`);
  for (const el of all) {
    for (const attr of [...el.attributes]) {
      const value = attr.value;
      let next = value;
      if (attr.name === 'id') next = prefix + value;
      else if (attr.name === 'href' || attr.name === 'xlink:href') {
        if (value.startsWith('#') && known.has(value.slice(1))) next = `#${prefix}${value.slice(1)}`;
      } else if (attr.name === 'aria-labelledby' || attr.name === 'aria-describedby') {
        next = value
          .split(/\s+/)
          .map((token) => (known.has(token) ? prefix + token : token))
          .join(' ');
      } else if (value.includes('url(')) next = rewriteUrls(value);
      if (next !== value) el.setAttribute(attr.name, next);
    }
    if (el.localName === 'style' && el.textContent) {
      const css = el.textContent;
      const next = rewriteUrls(css).replace(selectorRe, (_m, id: string) => `#${prefix}${id}`);
      if (next !== css) el.textContent = next;
    }
  }
  return clone;
}

/** SVG の自然な大きさ：viewBox → width・height 属性（% は除く）。どちらもなければ、画面の上の大きさ（fallback） */
export function svgNaturalSize(svg: SVGSVGElement, fallback: Size): Size {
  const box = svg
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , bw, bh] = box ?? [];
  if (box?.length === 4 && bw && bh && bw > 0 && bh > 0) return { w: bw, h: bh };
  const length = (attr: string | null): number => (attr && !attr.includes('%') ? Number.parseFloat(attr) : Number.NaN);
  const w = length(svg.getAttribute('width'));
  const h = length(svg.getAttribute('height'));
  if (w > 0 && h > 0) return { w, h };
  return fallback.w > 0 && fallback.h > 0 ? fallback : { w: 300, h: 150 };
}

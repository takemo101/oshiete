// draw.io のモデル（`DxModel`）→ インライン SVG（`<svg>` の要素）。頂点は `vertex.ts`・線は `edge.ts`・ラベルは `label.ts`。
import { Canvas } from './canvas';
import { drawEdge, drawEdgeLabel } from './edge';
import { DrawioError } from './error';
import type { Measure } from './text';
import type { DxModel, Theme } from './types';
import { drawVertex } from './vertex';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", "Segoe UI", sans-serif';

/** 図の上下左右の余白 */
const PAD = 12;
/** aria-label の長さの上限 */
const ARIA_MAX = 300;

export interface DrawioSvg {
  readonly svg: SVGSVGElement;
  /** 自然な大きさ */
  readonly size: { readonly w: number; readonly h: number };
  /** 描けなかったこと・代用したこと（図の下に、小さく出す） */
  readonly notes: readonly string[];
}

export function buildSvg(model: DxModel, opts: { readonly theme: Theme; readonly measure: Measure }): DrawioSvg {
  const canvas = new Canvas(model, opts.theme, opts.measure);
  for (const item of model.items) {
    if (item.kind === 'edge') drawEdge(canvas, item);
    else if (item.onEdge) drawEdgeLabel(canvas, item);
    else drawVertex(canvas, item);
  }
  const bounds = canvas.bounds();
  if (!bounds) throw new DrawioError('描ける図形がありません（セルがない・すべて非表示・つなぎ先のない線だけ）');
  const x = Math.floor(bounds.x - PAD);
  const y = Math.floor(bounds.y - PAD);
  const w = Math.ceil(bounds.w + PAD * 2);
  const h = Math.ceil(bounds.h + PAD * 2);
  const label = `draw.io の図：${canvas.texts.join(' ').replace(/\s+/g, ' ').trim()}`.slice(0, ARIA_MAX);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('font-family', FONT);
  svg.setAttribute('font-size', '12');
  svg.setAttribute('class', 'dx-svg');
  svg.append(canvas.root);
  const notes = [...model.notes];
  const bad = new Set<string>();
  for (const item of model.items) for (const k of item.style.badColors) bad.add(k);
  if (bad.size > 0) notes.push('使えない色の指定は、無視しました（#rrggbb・色名・none だけ使えます）');
  return { svg, size: { w, h }, notes };
}

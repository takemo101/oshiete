// SVG を組み立てる間の状態（描いた範囲・集めた文字・線の経路）と、色の解決。**要素は、`createElementNS` と `setAttribute`・`textContent` だけで作る**
// （`innerHTML`・文字列の連結で SVG を作らない：図の XML は非信頼のデータ）。色・数は、`style.ts` が検査したものだけを属性に入れる（`style` 属性・`href`・`<foreignObject>`・`<image>` は作らない）。
// 標準の色（`fillColor` なしの地・線・文字）は、テーマのトークン `var(--dx-ink, #リテラル)`：同じページでは、画面の外観に追従する。指定された色は、そのまま。
import type { Measure } from './text';
import type { DxItem, DxModel, DxVertex, Pt, Rect, Theme } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type Attrs = Readonly<Record<string, string | number | undefined>>;

export function el(name: string, attrs: Attrs = {}): SVGElement {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, String(v));
  return e;
}

export function polygon(pts: readonly Pt[], attrs: Attrs): SVGElement {
  return el('polygon', { points: pts.map((p) => `${r2(p.x)},${r2(p.y)}`).join(' '), ...attrs });
}

export const r2 = (n: number): number => Math.round(n * 100) / 100;

const BLACK = new Set(['#000', '#000000', 'black']);
const WHITE = new Set(['#fff', '#ffffff', 'white']);

/** テーマの標準の色（CSS のトークン。トークンのない単独の画像でも読めるように、リテラルを添える） */
export interface Palette {
  readonly ink: string;
  readonly fill: string;
  /** 画面の図の枠の地の色（線の上のラベルの地） */
  readonly paper: string;
}

const palette = (theme: Theme): Palette => {
  const lit =
    theme === 'dark'
      ? { ink: '#e4e4e7', fill: '#18181b', paper: '#27272a' }
      : { ink: '#000000', fill: '#ffffff', paper: '#ffffff' };
  return {
    ink: `var(--dx-ink, ${lit.ink})`,
    fill: `var(--dx-fill, ${lit.fill})`,
    paper: `var(--dx-paper, ${lit.paper})`,
  };
};

/** 色を参照する親（頂点）の鎖の上限（`inherit` の連鎖が、止まらないように） */
const INHERIT_DEPTH = 25;

export class Canvas {
  readonly root = el('g');
  readonly palette: Palette;
  /** 図の文字（aria-label 用） */
  readonly texts: string[] = [];
  /** 描いた線の経路（線の上のラベルが、位置を決めるのに使う） */
  readonly paths = new Map<string, Pt[]>();
  private x1 = Number.POSITIVE_INFINITY;
  private y1 = Number.POSITIVE_INFINITY;
  private x2 = Number.NEGATIVE_INFINITY;
  private y2 = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly model: DxModel,
    readonly theme: Theme,
    readonly measure: Measure,
  ) {
    this.palette = palette(theme);
  }

  grow(x: number, y: number): void {
    this.x1 = Math.min(this.x1, x);
    this.y1 = Math.min(this.y1, y);
    this.x2 = Math.max(this.x2, x);
    this.y2 = Math.max(this.y2, y);
  }

  growRect(r: Rect): void {
    this.grow(r.x, r.y);
    this.grow(r.x + r.w, r.y + r.h);
  }

  /** 描いた範囲（何も描いていなければ null） */
  bounds(): Rect | null {
    if (!Number.isFinite(this.x1)) return null;
    return { x: this.x1, y: this.y1, w: this.x2 - this.x1, h: this.y2 - this.y1 };
  }

  vertexOf(id: string | null): DxVertex | null {
    const item = id ? this.model.byId.get(id) : undefined;
    return item?.kind === 'vertex' ? item : null;
  }

  /** 色の解決：`inherit` は、親（頂点）から。未指定・使えない値は null */
  colorOf(item: DxItem, key: string): string | null {
    let c = item.style.color(key, this.theme);
    let cur: DxItem | null = item;
    for (let i = 0; c === 'inherit' && i < INHERIT_DEPTH; i++) {
      cur = cur?.kind === 'vertex' ? this.vertexOf(cur.container) : null;
      c = cur ? cur.style.color(key, this.theme) : null;
    }
    if (c === 'inherit') return null;
    // draw.io の既定の色（純粋な黒の線・文字／純粋な白の地）は、テーマの標準の色にする：ライトの図の黒い線が、ダークで見えなくならないように。これ以外の色は、そのまま
    if (c && (key === 'strokeColor' || key === 'fontColor') && BLACK.has(c)) return this.palette.ink;
    if (c && (key === 'fillColor' || key === 'swimlaneFillColor' || key === 'labelBackgroundColor') && WHITE.has(c)) {
      return this.palette.fill;
    }
    return c;
  }

  strokeAttrs(item: DxItem, stroke: string | null, defStroke: string): Record<string, string | number | undefined> {
    const st = item.style;
    const sw = st.num('strokeWidth', 1, 0, 20);
    const color = stroke ?? defStroke;
    const attrs: Record<string, string | number | undefined> = {
      stroke: color,
      'stroke-width': color === 'none' ? undefined : sw,
    };
    if (st.flag('dashed', false)) {
      const pattern = st.str('dashPattern')?.trim().replace(/\s+/g, ' ');
      const valid = pattern && /^[\d.]+(?: [\d.]+){0,7}$/.test(pattern) ? pattern : null;
      attrs['stroke-dasharray'] = valid ?? `${r2(3 * Math.max(1, sw))} ${r2(3 * Math.max(1, sw))}`;
    }
    const opacity = st.num('strokeOpacity', 100, 0, 100);
    if (opacity < 100) attrs['stroke-opacity'] = opacity / 100;
    return attrs;
  }

  fillAttrs(item: DxItem, fill: string | null, defFill: string): Record<string, string | number | undefined> {
    const opacity = item.style.num('fillOpacity', 100, 0, 100);
    return { fill: fill ?? defFill, 'fill-opacity': opacity < 100 ? opacity / 100 : undefined };
  }
}

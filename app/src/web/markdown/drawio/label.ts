// ラベル（図形・線の文字）を、箱の中に置く：折り返し・揃え・回転・地。文字は `textContent` で入れる。
import { type Canvas, el, r2 } from './canvas';
import { wrapText } from './text';
import type { DxItem, Rect } from './types';

export interface LabelOptions {
  readonly wrap: boolean;
  readonly align: string;
  readonly valign: string;
  readonly color: string;
  readonly fontSize: number;
  readonly rotate: boolean;
  /** ラベルの地の色（`none`・未指定は敷かない） */
  readonly background?: string | null;
  readonly padX?: number;
  readonly padY?: number;
}

export function drawLabel(
  canvas: Canvas,
  parent: SVGElement,
  item: DxItem,
  text: string,
  box: Rect,
  o: LabelOptions,
): void {
  if (!text) return;
  const { measure } = canvas;
  const st = item.style;
  const fs = o.fontSize;
  const fontStyle = st.num('fontStyle', 0, 0, 15);
  const bold = (fontStyle & 1) !== 0;
  const italic = (fontStyle & 2) !== 0;
  const underline = (fontStyle & 4) !== 0;
  const padX = o.padX ?? 4 + st.num('spacing', 0, 0, 200);
  const padY = o.padY ?? 2 + st.num('spacing', 0, 0, 200);
  const left = st.num('spacingLeft', 0, 0, 200);
  const right = st.num('spacingRight', 0, 0, 200);
  const top = st.num('spacingTop', 0, 0, 200);
  const bottom = st.num('spacingBottom', 0, 0, 200);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  // 回転（horizontal=0）：箱の縦横を入れ替えて、中心のまわりに -90°
  const b: Rect = o.rotate ? { x: cx - box.h / 2, y: cy - box.w / 2, w: box.h, h: box.w } : box;
  const lines = wrapText(text, o.wrap ? Math.max(1, b.w - 2 * padX - left - right) : null, fs, bold, measure);
  const lineHeight = fs * 1.2;
  const blockHeight = lines.length * lineHeight;
  let y0: number;
  if (o.valign === 'top') y0 = b.y + padY + top;
  else if (o.valign === 'bottom') y0 = b.y + b.h - padY - bottom - blockHeight;
  else y0 = b.y + (b.h - blockHeight) / 2 + (top - bottom) / 2;
  const anchor = o.align === 'left' ? 'start' : o.align === 'right' ? 'end' : 'middle';
  const x =
    o.align === 'left'
      ? b.x + padX + left
      : o.align === 'right'
        ? b.x + b.w - padX - right
        : b.x + b.w / 2 + (left - right) / 2;
  const g = el('g', {
    fill: o.color,
    'font-size': fs,
    'font-weight': bold ? 'bold' : undefined,
    'font-style': italic ? 'italic' : undefined,
    'text-decoration': underline ? 'underline' : undefined,
    'text-anchor': anchor,
    transform: o.rotate ? `rotate(-90 ${r2(cx)} ${r2(cy)})` : undefined,
  });
  const width = Math.max(...lines.map((l) => measure(l, fs, bold)), 0);
  // 文字の左端（anchor に応じて）
  const startX = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
  if (o.background && o.background !== 'none') {
    g.append(
      el('rect', {
        x: r2(startX - 2),
        y: r2(y0),
        width: r2(width + 4),
        height: r2(blockHeight),
        fill: o.background,
        stroke: 'none',
      }),
    );
  }
  for (const [i, line] of lines.entries()) {
    if (!line) continue;
    const t = el('text', { x: r2(x), y: r2(y0 + i * lineHeight + lineHeight / 2 + fs * 0.33) });
    t.textContent = line; // 文字として入れる（textContent）
    g.append(t);
  }
  parent.append(g);
  if (lines.length > 0) {
    if (o.rotate) {
      canvas.grow(cx - blockHeight / 2, cy - width / 2);
      canvas.grow(cx + blockHeight / 2, cy + width / 2);
    } else {
      canvas.grow(startX, y0);
      canvas.grow(startX + width, y0 + blockHeight);
    }
  }
  canvas.texts.push(...lines.filter(Boolean));
}

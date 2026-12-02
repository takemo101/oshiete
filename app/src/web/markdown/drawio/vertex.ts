// 頂点（図形）を SVG にする：形ごとの輪郭と、ラベルの置き場。形の種類は `ShapeKind`（`shapes.ts` の表）。
import { type Attrs, type Canvas, el, polygon, r2 } from './canvas';
import { drawLabel } from './label';
import { inkOn } from './style';
import type { DxVertex, Pt, Rect } from './types';

/** 輪郭を描いたあとの、ラベルの置き場 */
interface LabelPlan {
  readonly box: Rect;
  /** 見出しの帯の中で、縦書き（回転）にするか */
  readonly rotate: boolean;
}

/** 斜めの辺・縦の線の位置：`size`（幅に対する割合。`fixedSize=1` なら px。既定は割合 def）。幅の半分まで */
const offsetOf = (v: DxVertex, def: number): number =>
  v.style.flag('fixedSize', false)
    ? Math.min(v.rect.w / 2, v.style.num('size', 20, 0, 100_000))
    : v.rect.w * Math.min(0.5, v.style.num('size', def, 0, 0.5));

const rectEl = (r: Rect, attrs: Attrs, round?: number): SVGElement =>
  el('rect', {
    x: r2(r.x),
    y: r2(r.y),
    width: r2(r.w),
    height: r2(r.h),
    rx: round === undefined ? undefined : r2(round),
    ry: round === undefined ? undefined : r2(round),
    ...attrs,
  });

const lineEl = (x1: number, y1: number, x2: number, y2: number, attrs: Attrs): SVGElement =>
  el('line', { x1: r2(x1), y1: r2(y1), x2: r2(x2), y2: r2(y2), fill: 'none', ...attrs });

interface Paint {
  /** 塗りと線（図形の輪郭用） */
  readonly paint: Attrs;
  readonly fill: Attrs;
  readonly stroke: Attrs;
}

function drawOutline(canvas: Canvas, g: SVGElement, v: DxVertex, p: Paint): LabelPlan {
  const st = v.style;
  const r = v.rect;
  const { paint, fill, stroke } = p;
  const horizontal = st.flag('horizontal', true);
  switch (v.shape) {
    case 'ellipse':
      g.append(
        el('ellipse', { cx: r2(r.x + r.w / 2), cy: r2(r.y + r.h / 2), rx: r2(r.w / 2), ry: r2(r.h / 2), ...paint }),
      );
      return { box: { x: r.x + r.w * 0.09, y: r.y + r.h * 0.09, w: r.w * 0.82, h: r.h * 0.82 }, rotate: false };
    case 'rhombus':
      g.append(
        polygon(
          [
            { x: r.x + r.w / 2, y: r.y },
            { x: r.x + r.w, y: r.y + r.h / 2 },
            { x: r.x + r.w / 2, y: r.y + r.h },
            { x: r.x, y: r.y + r.h / 2 },
          ],
          paint,
        ),
      );
      return { box: { x: r.x + r.w * 0.19, y: r.y + r.h * 0.19, w: r.w * 0.62, h: r.h * 0.62 }, rotate: false };
    case 'terminator':
      g.append(rectEl(r, paint, Math.min(r.w, r.h) / 2));
      return { box: { x: r.x + r.h / 4, y: r.y, w: Math.max(0, r.w - r.h / 2), h: r.h }, rotate: false };
    case 'cylinder3':
    case 'cylinder': {
      const dy = Math.min(r.h / 2, Math.max(0, st.num('size', v.shape === 'cylinder3' ? 15 : 10, 0, 1000)));
      const rx = r.w / 2;
      const { x, y, w, h } = r;
      g.append(
        el('path', {
          d: `M${r2(x)} ${r2(y + dy)}L${r2(x)} ${r2(y + h - dy)}A${r2(rx)} ${r2(dy)} 0 0 0 ${r2(x + w)} ${r2(y + h - dy)}L${r2(x + w)} ${r2(y + dy)}A${r2(rx)} ${r2(dy)} 0 0 0 ${r2(x)} ${r2(y + dy)}Z`,
          ...paint,
        }),
        el('path', {
          d: `M${r2(x)} ${r2(y + dy)}A${r2(rx)} ${r2(dy)} 0 0 0 ${r2(x + w)} ${r2(y + dy)}`,
          fill: 'none',
          ...stroke,
        }),
      );
      return { box: { x, y: y + dy * 2, w, h: Math.max(0, h - dy * 2) }, rotate: false };
    }
    case 'process': {
      const s = offsetOf(v, 0.1);
      g.append(rectEl(r, paint));
      for (const x of [r.x + s, r.x + r.w - s]) g.append(lineEl(x, r.y, x, r.y + r.h, stroke));
      return { box: { x: r.x + s, y: r.y, w: Math.max(0, r.w - 2 * s), h: r.h }, rotate: false };
    }
    case 'parallelogram': {
      const o = offsetOf(v, 0.2);
      g.append(
        polygon(
          [
            { x: r.x + o, y: r.y },
            { x: r.x + r.w, y: r.y },
            { x: r.x + r.w - o, y: r.y + r.h },
            { x: r.x, y: r.y + r.h },
          ],
          paint,
        ),
      );
      return { box: { x: r.x + o / 2, y: r.y, w: Math.max(0, r.w - o), h: r.h }, rotate: false };
    }
    case 'hexagon': {
      const o = offsetOf(v, 0.25);
      const my = r.y + r.h / 2;
      g.append(
        polygon(
          [
            { x: r.x + o, y: r.y },
            { x: r.x + r.w - o, y: r.y },
            { x: r.x + r.w, y: my },
            { x: r.x + r.w - o, y: r.y + r.h },
            { x: r.x + o, y: r.y + r.h },
            { x: r.x, y: my },
          ],
          paint,
        ),
      );
      return { box: { x: r.x + o / 2, y: r.y, w: Math.max(0, r.w - o), h: r.h }, rotate: false };
    }
    case 'triangle': {
      const { x, y, w, h } = r;
      const dir = st.str('direction') ?? 'east';
      const pts: Pt[] =
        dir === 'north'
          ? [
              { x, y: y + h },
              { x: x + w / 2, y },
              { x: x + w, y: y + h },
            ]
          : dir === 'south'
            ? [
                { x, y },
                { x: x + w, y },
                { x: x + w / 2, y: y + h },
              ]
            : dir === 'west'
              ? [
                  { x: x + w, y },
                  { x, y: y + h / 2 },
                  { x: x + w, y: y + h },
                ]
              : [
                  { x, y },
                  { x: x + w, y: y + h / 2 },
                  { x, y: y + h },
                ];
      g.append(polygon(pts, paint));
      return { box: { x: x + w * 0.2, y: y + h * 0.2, w: w * 0.6, h: h * 0.6 }, rotate: false };
    }
    case 'document': {
      const { x, y, w, h } = r;
      const fy = h * 0.12;
      g.append(
        el('path', {
          d: `M${r2(x)} ${r2(y)}L${r2(x + w)} ${r2(y)}L${r2(x + w)} ${r2(y + h - fy)}Q${r2(x + w * 0.75)} ${r2(y + h - fy * 2)} ${r2(x + w / 2)} ${r2(y + h - fy)}T${r2(x)} ${r2(y + h - fy)}Z`,
          ...paint,
        }),
      );
      return { box: { x, y, w, h: h - fy }, rotate: false };
    }
    case 'actor': {
      const { x, y, w, h } = r;
      const headRadius = Math.min(w / 2, h * 0.16);
      const cx = x + w / 2;
      g.append(el('circle', { cx: r2(cx), cy: r2(y + headRadius + 1), r: r2(headRadius), ...paint }));
      const body: readonly (readonly [number, number, number, number])[] = [
        [cx, y + headRadius * 2 + 1, cx, y + h * 0.62],
        [x + w * 0.05, y + h * 0.38, x + w * 0.95, y + h * 0.38],
        [cx, y + h * 0.62, x + w * 0.1, y + h],
        [cx, y + h * 0.62, x + w * 0.9, y + h],
      ];
      for (const [x1, y1, x2, y2] of body) g.append(lineEl(x1, y1, x2, y2, stroke));
      return { box: r, rotate: false };
    }
    case 'lifeline': {
      const headHeight = Math.min(r.h, st.num('size', 40, 0, 1000));
      const cx = r.x + r.w / 2;
      g.append(rectEl({ x: r.x, y: r.y, w: r.w, h: headHeight }, paint));
      const line = { ...stroke };
      line['stroke-dasharray'] = st.flag('dashed', true) ? (line['stroke-dasharray'] ?? '8 8') : undefined;
      g.append(lineEl(cx, r.y + headHeight, cx, r.y + r.h, line));
      return { box: { x: r.x, y: r.y, w: r.w, h: headHeight }, rotate: false };
    }
    case 'frame': {
      // シーケンス図の枠（alt・opt・loop）：本体は、地なし（中の生命線・メッセージを隠さない）。左上に、題の札（`width`×`height`。右下の角が斜め）
      const tab = {
        w: Math.min(r.w, st.num('width', 60, 0, 100_000)),
        h: Math.min(r.h, st.num('height', 30, 0, 100_000)),
      };
      const cut = Math.min(10, tab.h / 2, tab.w / 2);
      g.append(
        rectEl(r, { ...canvas.fillAttrs(v, canvas.colorOf(v, 'fillColor'), 'none'), ...stroke }),
        polygon(
          [
            { x: r.x, y: r.y },
            { x: r.x + tab.w, y: r.y },
            { x: r.x + tab.w, y: r.y + tab.h - cut },
            { x: r.x + tab.w - cut, y: r.y + tab.h },
            { x: r.x, y: r.y + tab.h },
          ],
          paint,
        ),
      );
      return { box: { x: r.x, y: r.y, w: tab.w, h: tab.h }, rotate: false };
    }
    case 'swimlane':
    case 'table': {
      const startSize = Math.min(
        horizontal ? r.h : r.w,
        st.num('startSize', v.shape === 'swimlane' ? 23 : 0, 0, 100_000),
      );
      const bodyFill = canvas.colorOf(v, 'swimlaneFillColor');
      // 外枠と本体の地
      g.append(rectEl(r, { ...(v.shape === 'table' && !startSize ? paint : { fill: bodyFill ?? 'none' }), ...stroke }));
      if (startSize <= 0) return { box: { x: r.x, y: r.y, w: 0, h: 0 }, rotate: false };
      const head: Rect = horizontal
        ? { x: r.x, y: r.y, w: r.w, h: startSize }
        : { x: r.x, y: r.y, w: startSize, h: r.h };
      g.append(rectEl(head, { ...fill, ...stroke }));
      return { box: head, rotate: !horizontal };
    }
    case 'row':
    case 'partial': {
      // 辺ごとの線（top・left・bottom・right。既定は、すべて 1）。地は、枠なし
      g.append(rectEl(r, { ...fill, stroke: 'none' }));
      const sides: readonly (readonly [string, number, number, number, number])[] = [
        ['top', r.x, r.y, r.x + r.w, r.y],
        ['right', r.x + r.w, r.y, r.x + r.w, r.y + r.h],
        ['bottom', r.x, r.y + r.h, r.x + r.w, r.y + r.h],
        ['left', r.x, r.y, r.x, r.y + r.h],
      ];
      for (const [k, x1, y1, x2, y2] of sides) {
        if (st.flag(k, true) && stroke.stroke !== 'none') g.append(lineEl(x1, y1, x2, y2, stroke));
      }
      return { box: r, rotate: false };
    }
    case 'text':
      if (fill.fill !== 'none' || stroke.stroke !== 'none') g.append(rectEl(r, paint));
      return { box: r, rotate: false };
    case 'rect': {
      const rounded = st.flag('rounded', false);
      const arc = st.flag('absoluteArcSize', false)
        ? st.num('arcSize', 10, 0, 1000)
        : (Math.min(r.w, r.h) * st.num('arcSize', 15, 0, 50)) / 100;
      g.append(rectEl(r, paint, rounded ? arc : undefined));
      return { box: r, rotate: false };
    }
  }
}

export function drawVertex(canvas: Canvas, v: DxVertex): void {
  const st = v.style;
  const r = v.rect;
  const { palette } = canvas;
  canvas.growRect(r);
  const g = el('g');
  const noPaint = v.shape === 'text';
  const fillColor = canvas.colorOf(v, 'fillColor');
  const fill = canvas.fillAttrs(v, fillColor, noPaint ? 'none' : palette.fill);
  const stroke = canvas.strokeAttrs(v, canvas.colorOf(v, 'strokeColor'), noPaint ? 'none' : palette.ink);
  const rotation = st.num('rotation', 0, -360, 360);
  if (rotation) g.setAttribute('transform', `rotate(${rotation} ${r2(r.x + r.w / 2)} ${r2(r.y + r.h / 2)})`);
  const opacity = st.num('opacity', 100, 0, 100);
  if (opacity < 100) g.setAttribute('opacity', String(opacity / 100));

  const plan = drawOutline(canvas, g, v, { paint: { ...fill, ...stroke }, fill, stroke });
  if (v.text) {
    // 外側のラベル（図形の下・上・右・左）
    const verticalPosition = st.str('verticalLabelPosition');
    const horizontalPosition = st.str('labelPosition');
    let box = plan.box;
    let align = st.str('align') ?? 'center';
    let valign = st.str('verticalAlign') ?? 'middle';
    let wrapWidth = true;
    if (verticalPosition === 'bottom') {
      box = { x: r.x, y: r.y + r.h, w: r.w, h: 0 };
      valign = 'top';
    } else if (verticalPosition === 'top') {
      box = { x: r.x, y: r.y, w: r.w, h: 0 };
      valign = 'bottom';
    } else if (horizontalPosition === 'right') {
      box = { x: r.x + r.w, y: r.y, w: 0, h: r.h };
      align = 'left';
      wrapWidth = false;
    } else if (horizontalPosition === 'left') {
      box = { x: r.x, y: r.y, w: 0, h: r.h };
      align = 'right';
      wrapWidth = false;
    }
    // 文字の色：指定があればそれ。なければ、指定の地（具体的な色）の上は、地に合わせた黒か白・それ以外は、テーマの色
    const specified = canvas.colorOf(v, 'fontColor');
    const onFill = fillColor && fillColor !== 'none' ? inkOn(fillColor) : null;
    const framed = v.shape === 'swimlane' || v.shape === 'table' || v.shape === 'row' || v.shape === 'partial';
    drawLabel(canvas, g, v, v.text, box, {
      wrap: wrapWidth && st.str('whiteSpace') === 'wrap',
      align,
      valign,
      color: specified && specified !== 'none' ? specified : (onFill ?? palette.ink),
      fontSize: st.num('fontSize', 12, 4, 120),
      rotate: plan.rotate || (!st.flag('horizontal', true) && !framed && v.shape !== 'lifeline'),
      background: canvas.colorOf(v, 'labelBackgroundColor'),
    });
  }
  canvas.root.append(g);
}

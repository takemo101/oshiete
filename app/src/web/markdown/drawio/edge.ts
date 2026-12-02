// 線（`edge`）と、線の上のラベルを SVG にする。経路は `route.ts`（直交の簡易ルーティング。他の図形を避ける探索はしない）。
// 矢印は、多角形で描く（`<marker>` の `url(#…)` を使わない：id がないので、拡大表示の複製〔id の付け替え〕で壊れない）。
import { type Attrs, type Canvas, el, polygon, r2 } from './canvas';
import { drawLabel } from './label';
import {
  arrowKind,
  arrowShape,
  autoDir,
  centerOf,
  type Dir,
  explicitPort,
  labelPoint,
  type Port,
  pathData,
  perimeterPoint,
  routeOrthogonal,
  sidePort,
} from './route';
import { inkOn } from './style';
import type { DxEdge, DxVertex, Pt, Rect } from './types';

/** 角を丸める半径（`rounded=1` の線） */
const ROUND = 10;

/** 生命線（umlLifeline）の端：相手の高さで、中心の縦線に水平につなぐ */
function lifelinePort(v: DxVertex | null, other: Pt, otherIsLifeline: boolean): Port | null {
  if (v?.shape !== 'lifeline') return null;
  const head = Math.min(v.rect.h, v.style.num('size', 40, 0, 1000));
  const y = otherIsLifeline ? v.rect.y + head + 24 : Math.min(v.rect.y + v.rect.h, Math.max(v.rect.y + head, other.y));
  const cx = v.rect.x + v.rect.w / 2;
  return { p: { x: cx, y }, dir: other.x >= cx ? 'E' : 'W' };
}

/** `perimeter=orthogonalPerimeter`（シーケンス図の活性化の帯）の端：相手の高さで、左右どちらかの辺に、水平につなぐ */
function orthogonalPort(v: DxVertex | null, other: Pt): Port | null {
  if (v?.style.str('perimeter') !== 'orthogonalPerimeter') return null;
  const { x, y, w, h } = v.rect;
  const east = other.x >= x + w / 2;
  return { p: { x: east ? x + w : x, y: Math.min(y + h, Math.max(y, other.y)) }, dir: east ? 'E' : 'W' };
}

/** 線の経路（頂点・端の点・経由点・スタイルから）。つなぐ先のない線は null */
function routeOf(canvas: Canvas, e: DxEdge): Pt[] | null {
  const st = e.style;
  const sv = canvas.vertexOf(e.source);
  const tv = canvas.vertexOf(e.target);
  const sRect: Rect | null = sv ? sv.rect : e.sourcePoint && { ...e.sourcePoint, w: 0, h: 0 };
  const tRect: Rect | null = tv ? tv.rect : e.targetPoint && { ...e.targetPoint, w: 0, h: 0 };
  if (!sRect || !tRect) return null;
  const edgeStyle = (st.str('edgeStyle') ?? '').toLowerCase();
  const first = e.points[0];
  const last = e.points.at(-1);
  const optional = (k: string): number | null => (st.str(k) === undefined ? null : st.num(k, 0.5, -1000, 1000));
  const exit = sv
    ? explicitPort(sRect, optional('exitX'), optional('exitY'), st.num('exitDx', 0), st.num('exitDy', 0))
    : null;
  const entry = tv
    ? explicitPort(tRect, optional('entryX'), optional('entryY'), st.num('entryDx', 0), st.num('entryDy', 0))
    : null;
  const tCenter = centerOf(tRect);
  const sCenter = centerOf(sRect);
  const sLife = lifelinePort(sv, first ?? tCenter, tv?.shape === 'lifeline');
  const tLife = lifelinePort(tv, last ?? sCenter, sv?.shape === 'lifeline');

  if (sv && tv && sv.id === tv.id && e.points.length === 0 && !exit && !entry) {
    // 自分自身への線：右の辺から出て、右の辺に戻る
    const { x, y, w, h } = sv.rect;
    return [
      { x: x + w, y: y + h * 0.3 },
      { x: x + w + 30, y: y + h * 0.3 },
      { x: x + w + 30, y: y + h * 0.7 },
      { x: x + w, y: y + h * 0.7 },
    ];
  }
  if (/orthogonal|elbow|entityrelation/.test(edgeStyle)) {
    // elbowEdgeStyle：`elbow=vertical` なら縦に出入り（上下の辺）・それ以外は、横（左右の辺）。orthogonalEdgeStyle は、相対位置から決める
    const elbow = edgeStyle.includes('elbow');
    const dirTo = (r: Rect, to: Pt, size?: { w: number; h: number }): Dir => {
      if (!elbow) return autoDir(r, to, size);
      const c = centerOf(r);
      return st.str('elbow') === 'vertical' ? (to.y >= c.y ? 'S' : 'N') : to.x >= c.x ? 'E' : 'W';
    };
    const a: Port =
      exit ??
      sLife ??
      sidePort(
        sRect,
        dirTo(sRect, first ?? (tLife ? tLife.p : tCenter), first ? undefined : { w: tRect.w, h: tRect.h }),
      );
    const b: Port =
      entry ?? tLife ?? sidePort(tRect, dirTo(tRect, last ?? a.p, last ? undefined : { w: sRect.w, h: sRect.h }));
    // 点だけの端（図形につながっていない）：向かう向きに、点から出る
    const from: Port = sv ? a : { p: a.p, dir: dirTo(sRect, first ?? b.p) };
    const to: Port = tv ? b : { p: b.p, dir: dirTo(tRect, last ?? from.p) };
    return routeOrthogonal(from, to, e.points);
  }
  // まっすぐな線（経由点を通る折れ線）
  const sOrthogonal = exit || sLife ? null : orthogonalPort(sv, first ?? entry?.p ?? tCenter);
  const tOrthogonal = entry || tLife ? null : orthogonalPort(tv, last ?? exit?.p ?? sOrthogonal?.p ?? sCenter);
  const startToward = first ?? (tLife ? tLife.p : tCenter);
  const endToward = last ?? (sLife ? sLife.p : sCenter);
  const start = exit
    ? exit.p
    : sLife
      ? sLife.p
      : sOrthogonal
        ? sOrthogonal.p
        : sv
          ? perimeterPoint(sRect, sv.shape, startToward)
          : sRect;
  const end = entry
    ? entry.p
    : tLife
      ? tLife.p
      : tOrthogonal
        ? tOrthogonal.p
        : tv
          ? perimeterPoint(tRect, tv.shape, endToward)
          : tRect;
  // 経由点がなく、生命線どうしなら、水平にそろえる
  if (e.points.length === 0 && sLife && tLife) return [sLife.p, { x: tLife.p.x, y: sLife.p.y }];
  return [{ x: start.x, y: start.y }, ...e.points, { x: end.x, y: end.y }];
}

const dirAt = (a: Pt, b: Pt): Pt => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};

/** 端 `i` を、隣の点 `j` の方へ `by` だけ縮める（矢印の分。線の長さの 8 割まで） */
function shorten(line: Pt[], i: number, j: number, by: number): void {
  const a = line[i];
  const b = line[j];
  if (!a || !b) return;
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  const k = Math.min(by, l * 0.8) / (l || 1);
  line[i] = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

export function drawEdge(canvas: Canvas, e: DxEdge): void {
  const st = e.style;
  const { palette } = canvas;
  const pts = routeOf(canvas, e);
  if (!pts || pts.length < 2) return;
  canvas.paths.set(e.id, pts);

  const sw = st.num('strokeWidth', 1, 0, 20);
  const stroke = canvas.colorOf(e, 'strokeColor') ?? palette.ink;
  const g = el('g');
  const opacity = st.num('opacity', 100, 0, 100);
  if (opacity < 100) g.setAttribute('opacity', String(opacity / 100));

  const n = pts.length;
  const tip = pts[n - 1];
  const tail = pts[n - 2];
  const origin = pts[0];
  const second = pts[1];
  if (!tip || !tail || !origin || !second) return;
  const endShape = arrowShape(
    arrowKind(st.str('endArrow'), 'classic'),
    tip,
    dirAt(tail, tip),
    st.num('endSize', 6, 1, 40),
    sw,
  );
  const startShape = arrowShape(
    arrowKind(st.str('startArrow'), 'none'),
    origin,
    dirAt(second, origin),
    st.num('startSize', 6, 1, 40),
    sw,
  );
  // 線は、矢印の分だけ縮める
  const line = pts.map((p) => ({ ...p }));
  if (endShape) shorten(line, n - 1, n - 2, endShape.shorten);
  if (startShape) shorten(line, 0, 1, startShape.shorten);
  g.append(
    el('path', {
      d: pathData(line, st.flag('rounded', false) ? ROUND : 0),
      fill: 'none',
      'stroke-linejoin': 'round',
      ...canvas.strokeAttrs(e, stroke, palette.ink),
    }),
  );
  for (const [shape, fillKey] of [
    [endShape, 'endFill'],
    [startShape, 'startFill'],
  ] as const) {
    if (!shape) continue;
    const common: Attrs = {
      stroke,
      'stroke-width': sw,
      'stroke-linejoin': 'round',
      fill: shape.filled ? (st.flag(fillKey, true) ? stroke : palette.fill) : 'none',
    };
    if (shape.circle) {
      g.append(el('circle', { cx: r2(shape.circle.c.x), cy: r2(shape.circle.c.y), r: r2(shape.circle.r), ...common }));
    } else if (shape.filled) {
      g.append(polygon(shape.points, common));
    } else {
      g.append(el('polyline', { points: shape.points.map((p) => `${r2(p.x)},${r2(p.y)}`).join(' '), ...common }));
    }
  }
  for (const p of pts) canvas.grow(p.x, p.y);
  canvas.root.append(g);

  if (!e.text) return;
  // 線の上のラベルは、既定で、図の枠の地の色を敷く（線と重なっても読める。draw.io の既定と同じ）。`labelBackgroundColor=none` で、敷かない
  const at = labelPoint(pts, e.label.x, e.label.y, e.label.offset);
  const bgSpecified = canvas.colorOf(e, 'labelBackgroundColor');
  const specified = canvas.colorOf(e, 'fontColor');
  const onBackground = bgSpecified && bgSpecified !== 'none' ? inkOn(bgSpecified) : null;
  const va = st.str('verticalAlign');
  const lg = el('g');
  drawLabel(
    canvas,
    lg,
    e,
    e.text,
    { x: at.x, y: at.y, w: 0, h: 0 },
    {
      wrap: false,
      align: 'center',
      valign: va === 'bottom' || va === 'top' ? va : 'middle',
      color: specified && specified !== 'none' ? specified : (onBackground ?? palette.ink),
      fontSize: st.num('fontSize', 11, 4, 120),
      rotate: false,
      background: bgSpecified ?? palette.paper,
      padX: 0,
      padY: 4,
    },
  );
  canvas.root.append(lg);
}

/** 線の上のラベル（親が線の頂点）：線のあとで描く */
export function drawEdgeLabel(canvas: Canvas, v: DxVertex): void {
  const o = v.onEdge;
  const pts = o ? canvas.paths.get(o.edge) : undefined;
  if (!o || !pts || !v.text) return;
  const { palette } = canvas;
  const at = labelPoint(pts, o.x, o.y, o.offset);
  const fill = canvas.colorOf(v, 'fillColor');
  const bgSpecified = canvas.colorOf(v, 'labelBackgroundColor') ?? (fill && fill !== 'none' ? fill : null);
  const specified = canvas.colorOf(v, 'fontColor');
  const onBackground = bgSpecified && bgSpecified !== 'none' ? inkOn(bgSpecified) : null;
  const g = el('g');
  drawLabel(
    canvas,
    g,
    v,
    v.text,
    { x: at.x, y: at.y, w: 0, h: 0 },
    {
      wrap: false,
      align: 'center',
      valign: 'middle',
      color: specified && specified !== 'none' ? specified : (onBackground ?? palette.ink),
      fontSize: v.style.num('fontSize', 11, 4, 120),
      rotate: false,
      background: bgSpecified ?? palette.paper,
      padX: 0,
      padY: 0,
    },
  );
  canvas.root.append(g);
}

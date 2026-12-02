// 拡大ビューアの、ズーム・パンの計算（純粋）。`x`・`y` は、窓の左上から、内容の左上までの距離（px）。内容は、左上を原点に拡大する。

export interface Size {
  readonly w: number;
  readonly h: number;
}

export interface View {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

export const MIN_SCALE = 0.2;
export const MAX_SCALE = 10;
export const STEP = 1.25;

const clampScale = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** 窓に収まる大きさ（余白つき）で、中央に置く。測れないとき（大きさが 0）は、等倍 */
export function fitView(viewport: Size, content: Size, margin = 0.94): View {
  if (viewport.w <= 0 || viewport.h <= 0 || content.w <= 0 || content.h <= 0) return { scale: 1, x: 0, y: 0 };
  const scale = clampScale(Math.min((viewport.w * margin) / content.w, (viewport.h * margin) / content.h));
  return { scale, x: (viewport.w - content.w * scale) / 2, y: (viewport.h - content.h * scale) / 2 };
}

/** 窓の点（cx, cy）の下にある内容の場所を動かさずに、倍率を `factor` 倍にする */
export function zoomAt(view: View, factor: number, cx: number, cy: number): View {
  const scale = clampScale(view.scale * factor);
  const k = scale / view.scale;
  return { scale, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k };
}

export const panBy = (view: View, dx: number, dy: number): View => ({ ...view, x: view.x + dx, y: view.y + dy });

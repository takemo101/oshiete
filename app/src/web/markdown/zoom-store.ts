// 画像・図の「拡大表示」。どの Markdown の中の画像・図からも、同じ 1 つの拡大表示で開く（画面に `ZoomHost` を 1 つ置く）。
import { create } from 'zustand';
import type { Size } from './zoom-math';

export type Zoomed =
  | { readonly kind: 'image'; readonly src: string; readonly alt: string }
  /** `node`：id を付け替えた複製（`cloneSvgForZoom`）。`size`：本文での大きさ（自然な大きさが分からないときの代わり） */
  | { readonly kind: 'svg'; readonly node: SVGSVGElement; readonly size: Size };

interface ZoomState {
  readonly zoomed: Zoomed | null;
  open(target: Zoomed): void;
  close(): void;
}

export const useZoom = create<ZoomState>((set) => ({
  zoomed: null,
  open: (target) => set({ zoomed: target }),
  close: () => set({ zoomed: null }),
}));

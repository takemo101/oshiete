// 本文の画像・図を「押した」と見なす操作の判定。文字を選ぶ操作・押した位置から離れたドラッグ・修飾キーつき・左ボタン以外では、拡大表示を開かない。
import { isClickGesture } from './zoom-math';

let lastDown: { x: number; y: number } | null = null;

/** マウス・指を押した位置を控える（`onPointerDown` から） */
export function noteDown(e: { readonly clientX: number; readonly clientY: number }): void {
  lastDown = { x: e.clientX, y: e.clientY };
}

/** この click は、拡大表示を開く操作か。キーボード（`detail` が 0）の click は、いつも開く */
export function opensZoom(e: {
  readonly button: number;
  readonly detail: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly clientX: number;
  readonly clientY: number;
}): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (e.detail === 0) return true;
  if (!isClickGesture(lastDown, { x: e.clientX, y: e.clientY })) return false;
  const selection = globalThis.getSelection?.();
  return !selection || selection.isCollapsed;
}

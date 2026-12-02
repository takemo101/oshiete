// 左の「質問の一覧」の幅の計算（純粋）：範囲・本文の最小幅を守る上限・ドラッグで「畳む」境・矢印キーの 1 歩。
import { OUTLINE_WIDTH } from '../../persistence/ui-preferences';

export const SIDE_DEFAULT = OUTLINE_WIDTH.default;
export const SIDE_MIN = OUTLINE_WIDTH.min;
export const SIDE_MAX = OUTLINE_WIDTH.max;
/** ドラッグ中に、ポインターがここ（px）より左へ行くと、離したときに畳む */
export const SIDE_COLLAPSE_BELOW = 140;
/** 畳んだときの、細いレールの幅 */
export const RAIL_WIDTH = 44;
/** 矢印キーの、1 回の変化量 */
export const KEY_STEP = 24;
/** 一覧を開いていても、残す本文の最小の幅 */
export const MAIN_MIN = 520;

/** 窓の幅に対する、一覧の幅の上限（本文の最小幅を守る）。下限は割らない */
export const sideMaxFor = (viewportWidth: number): number =>
  Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.floor(viewportWidth) - MAIN_MIN));

/** 範囲 [SIDE_MIN, max] に収める */
export const clampSide = (width: number, max: number = SIDE_MAX): number =>
  Math.min(Math.max(Math.round(width), SIDE_MIN), max);

export interface DragOutcome {
  /** ドラッグ中に、見せる幅 */
  readonly width: number;
  /** 離すと畳む（ポインターが `SIDE_COLLAPSE_BELOW` 未満） */
  readonly collapse: boolean;
}

/** ポインターの位置 x（一覧の左端から）から、ドラッグ中の幅と、「離すと畳む」かを決める */
export function dragOutcome(x: number, max: number): DragOutcome {
  return { width: clampSide(x, max), collapse: x < SIDE_COLLAPSE_BELOW };
}

/** 矢印キー（← →）の 1 歩。下限・上限で止まる（畳まない） */
export const steppedSide = (current: number, key: 'ArrowLeft' | 'ArrowRight', max: number): number =>
  clampSide(current + (key === 'ArrowRight' ? KEY_STEP : -KEY_STEP), max);

// ピンの操作（純粋）。ピンの番号は、回答の `pins` の並びの順（1 始まり）。
// 位置は、プレビューの箱の左上を 0・右下を 100 とした割合（%）。
import { type OptionId, type Percent, PINS_MAX, type Pin, toPercent } from '../../../shared';

export { PINS_MAX };

/** どのプレビューか（案 × プレビューの添字） */
export interface Spot {
  readonly opt: OptionId;
  readonly block: number;
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Position {
  readonly x: Percent;
  readonly y: Percent;
}

/** 画面上の点（clientX・clientY）が、箱のどこか（割合）。箱の外は、端に寄せる */
export const percentIn = (box: Box, clientX: number, clientY: number): Position => ({
  x: toPercent(((clientX - box.left) / box.width) * 100),
  y: toPercent(((clientY - box.top) / box.height) * 100),
});

export const CENTER: Position = { x: toPercent(50), y: toPercent(50) };

/** そのプレビューに立っている（立てる）ピンか */
export const isOn = (pin: Spot, spot: Spot): boolean => pin.opt === spot.opt && pin.block === spot.block;
export const isFull = (pins: readonly Pin[]): boolean => pins.length >= PINS_MAX;

/** 末尾に足す。上限に達していれば、そのまま */
export const appended = (pins: readonly Pin[], pin: Pin): readonly Pin[] => (isFull(pins) ? pins : [...pins, pin]);

export const reworded = (pins: readonly Pin[], index: number, text: string): readonly Pin[] =>
  pins.map((p, i) => (i === index ? { ...p, text } : p));

export const moved = (pins: readonly Pin[], index: number, to: Position): readonly Pin[] =>
  pins.map((p, i) => (i === index ? { ...p, x: to.x, y: to.y } : p));

export const without = (pins: readonly Pin[], index: number): readonly Pin[] => pins.filter((_, i) => i !== index);

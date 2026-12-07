// draw.io の図の中間モデル（XML を読んだ結果。SVG は、ここには無い）。座標は、図全体の絶対座標。
import type { Appearance } from '../../../shared';
import type { Style } from './style';

/** 描く外観（shared の `Appearance`）。`light-dark(a,b)` の色と、標準の色の選択に使う */
export type Theme = Appearance;

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** 描ける図形の種類（これ以外の shape は、四角で代用して、記録する） */
export type ShapeKind =
  | 'rect'
  | 'ellipse'
  | 'rhombus'
  | 'cylinder3'
  | 'cylinder'
  | 'process'
  | 'parallelogram'
  | 'hexagon'
  | 'document'
  | 'text'
  | 'actor'
  | 'swimlane'
  | 'table'
  | 'row'
  | 'partial'
  | 'lifeline'
  | 'frame'
  | 'triangle'
  | 'terminator';

interface DxCommon {
  readonly id: string;
  /** ラベル（文字だけ。HTML は、タグを外してある） */
  readonly text: string;
  readonly style: Style;
}

export interface DxVertex extends DxCommon {
  readonly kind: 'vertex';
  readonly shape: ShapeKind;
  /** 絶対座標 */
  readonly rect: Rect;
  /** 親（頂点）の id。レイヤーが親なら null */
  readonly container: string | null;
  /** 線の上のラベル（親が線）：線の中の位置（-1〜1）・直交方向のずれ・ずらし */
  readonly onEdge: { readonly edge: string; readonly x: number; readonly y: number; readonly offset: Pt } | null;
}

export interface DxEdge extends DxCommon {
  readonly kind: 'edge';
  readonly source: string | null;
  readonly target: string | null;
  /** 端の点（頂点につながっていないとき）：絶対座標 */
  readonly sourcePoint: Pt | null;
  readonly targetPoint: Pt | null;
  /** 経由点：絶対座標 */
  readonly points: readonly Pt[];
  /** 線の上のラベルの位置：x（-1〜1）・y（直交方向のずれ）・offset */
  readonly label: { readonly x: number; readonly y: number; readonly offset: Pt };
}

export type DxItem = DxVertex | DxEdge;

export interface DxModel {
  /** 描く順（レイヤーの順に：頂点は、親が子より先・線は、そのレイヤーの頂点の上） */
  readonly items: readonly DxItem[];
  readonly byId: ReadonlyMap<string, DxItem>;
  /** 描けなかったこと・代用したこと（利用者に知らせる） */
  readonly notes: readonly string[];
}

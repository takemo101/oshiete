// draw.io の図のテストが共有する道具：XML の組み立てと、モデル・SVG への変換（検査済みの値を返す。失敗は、テストの失敗）。
import { buildModel } from '../../src/web/markdown/drawio/model';
import { buildSvg, type DrawioSvg } from '../../src/web/markdown/drawio/svg';
import { approxMeasure } from '../../src/web/markdown/drawio/text';
import type { DxEdge, DxModel, DxVertex, Theme } from '../../src/web/markdown/drawio/types';
import { pageOf } from '../../src/web/markdown/drawio/xml';

export const wrap = (cells: string): string =>
  `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`;

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const geometry = (x: number, y: number, w: number, h: number): string =>
  `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/>`;

/** 頂点（`value`・`style` は、XML の実体に直す） */
export const vertex = (id: string, x: number, y: number, w: number, h: number, style = '', value = '', parent = '1') =>
  `<mxCell id="${id}" value="${esc(value)}" style="${esc(style)}" vertex="1" parent="${parent}">${geometry(x, y, w, h)}</mxCell>`;

/** 線（`geo`：`<mxGeometry>` の中身） */
export const edge = (id: string, source: string, target: string, style = '', value = '', geo = '') =>
  `<mxCell id="${id}" value="${esc(value)}" style="${esc(style)}" edge="1" parent="1" source="${source}" target="${target}"><mxGeometry relative="1" as="geometry">${geo}</mxGeometry></mxCell>`;

/** XML（展開済み）→ モデル。圧縮された図は、先に展開しておく */
export function modelOf(xml: string): DxModel {
  const page = pageOf(xml);
  if (page.kind !== 'model') throw new Error('圧縮された図は、先に展開してください');
  return buildModel(page.model, page.pages);
}

export const drawCells = (cells: string, theme: Theme = 'light'): DrawioSvg =>
  buildSvg(modelOf(wrap(cells)), { theme, measure: approxMeasure });

export function vertexOf(model: DxModel, id: string): DxVertex {
  const item = model.byId.get(id);
  if (item?.kind !== 'vertex') throw new Error(`頂点 ${id} がありません`);
  return item;
}

export function edgeOf(model: DxModel, id: string): DxEdge {
  const item = model.byId.get(id);
  if (item?.kind !== 'edge') throw new Error(`線 ${id} がありません`);
  return item;
}

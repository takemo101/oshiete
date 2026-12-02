// draw.io の XML の入口：文字列 → DOM（上限・DOCTYPE の検査）→ ページ（`<mxGraphModel>` か、圧縮された `<diagram>`）→ セル（`mxCell`）。
// 入力は、`<mxGraphModel>`（draw.io の「エクスポート → XML」）か、`<mxfile><diagram>…`（圧縮されていない形か、圧縮された形）。最初のページだけ描く。
// **図の XML は非信頼のデータ**：大きさ・セルの数・座標に上限があり、超えたら `DrawioError`。
import { DrawioError } from './error';
import { LIMITS } from './limits';
import type { Pt } from './types';

/** `<mxfile>` の `<diagram>` の、最初のページ（`<mxGraphModel>` を直接持つ形）か、圧縮された文字列 */
export type DiagramPage =
  | { readonly kind: 'model'; readonly model: Element; readonly pages: number }
  | { readonly kind: 'compressed'; readonly text: string; readonly pages: number };

export interface RawCell {
  readonly id: string;
  readonly parent: string | null;
  readonly vertex: boolean;
  readonly edge: boolean;
  readonly source: string | null;
  readonly target: string | null;
  readonly value: string;
  readonly style: string;
  readonly visible: boolean;
  readonly geometry: RawGeometry | null;
}

interface RawGeometry {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly relative: boolean;
  readonly sourcePoint: Pt | null;
  readonly targetPoint: Pt | null;
  readonly offset: Pt;
  readonly points: readonly Pt[];
}

const childrenNamed = (el: Element, name: string): Element[] => [...el.children].filter((c) => c.localName === name);

function attrNumber(el: Element, name: string): number {
  const raw = el.getAttribute(name);
  if (raw === null || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  if (Math.abs(n) > LIMITS.coord) throw new DrawioError(`座標・大きさが範囲（±${LIMITS.coord}）を超えています`);
  return n;
}

const pointOf = (el: Element): Pt => ({ x: attrNumber(el, 'x'), y: attrNumber(el, 'y') });

function readGeometry(cell: Element): RawGeometry | null {
  const g = childrenNamed(cell, 'mxGeometry')[0];
  if (!g) return null;
  const named = (as: string): Pt | null => {
    const p = childrenNamed(g, 'mxPoint').find((e) => e.getAttribute('as') === as);
    return p ? pointOf(p) : null;
  };
  const array = childrenNamed(g, 'Array').find((a) => a.getAttribute('as') === 'points');
  return {
    x: attrNumber(g, 'x'),
    y: attrNumber(g, 'y'),
    w: attrNumber(g, 'width'),
    h: attrNumber(g, 'height'),
    relative: g.getAttribute('relative') === '1',
    sourcePoint: named('sourcePoint'),
    targetPoint: named('targetPoint'),
    offset: named('offset') ?? { x: 0, y: 0 },
    points: array ? childrenNamed(array, 'mxPoint').map(pointOf) : [],
  };
}

/** `<mxGraphModel>` の `<root>` から、セルを読む（`object`・`UserObject` の包みも読む：`label` が、ラベル） */
export function readCells(model: Element): RawCell[] {
  const root = childrenNamed(model, 'root')[0];
  if (!root) throw new DrawioError('<mxGraphModel> に <root> がありません');
  const cells: RawCell[] = [];
  for (const el of root.children) {
    const wrapped = el.localName === 'object' || el.localName === 'UserObject' || el.localName === 'Object';
    const cell = wrapped ? childrenNamed(el, 'mxCell')[0] : el.localName === 'mxCell' ? el : undefined;
    if (!cell) continue;
    if (cells.length >= LIMITS.cells) throw new DrawioError(`セルが多すぎます（上限 ${LIMITS.cells}）`);
    const id = (wrapped ? el : cell).getAttribute('id') ?? cell.getAttribute('id');
    if (id === null || id === '') continue;
    cells.push({
      id,
      parent: cell.getAttribute('parent'),
      vertex: cell.getAttribute('vertex') === '1',
      edge: cell.getAttribute('edge') === '1',
      source: cell.getAttribute('source'),
      target: cell.getAttribute('target'),
      value: wrapped ? (el.getAttribute('label') ?? '') : (cell.getAttribute('value') ?? ''),
      style: cell.getAttribute('style') ?? '',
      visible: cell.getAttribute('visible') !== '0',
      geometry: readGeometry(cell),
    });
  }
  return cells;
}

function parseXml(xml: string): Document {
  if (xml.length > LIMITS.xml) throw new DrawioError(`XML が大きすぎます（上限 ${LIMITS.xml / 1000}KB）`);
  // 実体の定義は使わない（実体の展開で、大きくなるのを防ぐ）
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml)) throw new DrawioError('DOCTYPE・ENTITY は使えません');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new DrawioError('XML を読めません（閉じていないタグ・不正な文字など）');
  }
  return doc;
}

/** XML 文字列から、最初のページを取り出す（`mxGraphModel` か `mxfile`） */
export function pageOf(xml: string): DiagramPage {
  const top = parseXml(xml).documentElement;
  if (top.localName === 'mxGraphModel') return { kind: 'model', model: top, pages: 1 };
  if (top.localName !== 'mxfile') throw new DrawioError('<mxGraphModel> か <mxfile> で始めてください');
  const diagrams = childrenNamed(top, 'diagram');
  const first = diagrams[0];
  if (!first) throw new DrawioError('<mxfile> に <diagram> がありません');
  const inner = childrenNamed(first, 'mxGraphModel')[0];
  if (inner) return { kind: 'model', model: inner, pages: diagrams.length };
  const text = (first.textContent ?? '').trim();
  if (!text) throw new DrawioError('<diagram> が空です');
  return { kind: 'compressed', text, pages: diagrams.length };
}

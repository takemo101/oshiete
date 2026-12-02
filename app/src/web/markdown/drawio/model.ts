// draw.io の `<mxGraphModel>` → 中間モデル（`DxModel`：図形・線・親子・描く順）。parse, don't validate：ここを通ったモデルは、上限内で、親子が循環せず、座標が絶対になっている。
// セル（`mxCell`）：頂点（`vertex`）・線（`edge`）・レイヤー（親が `0` の、頂点でも線でもないセル）。頂点の座標は、親の左上からの相対（ここで、絶対にする）。
// 存在しない親は、最上位として扱い、記録する（`notes`）。
import { DrawioError } from './error';
import { LIMITS } from './limits';
import { SHAPES } from './shapes';
import { parseStyle, type Style } from './style';
import { htmlToText } from './text';
import type { DxEdge, DxItem, DxModel, DxVertex, Pt, Rect, ShapeKind } from './types';
import { type RawCell, readCells } from './xml';

/** ラベルの文字：`html=1` なら、タグを外す（`htmlToText`）。そうでなければ、そのまま */
function labelOf(value: string, style: Style): string {
  if (!value) return '';
  return style.flag('html', false) ? htmlToText(value) : value.slice(0, 2000);
}

const DUPLICATE_NOTE = '同じ id のセルがあります（最初のものだけ使いました）';

export function buildModel(model: Element, pages: number): DxModel {
  const notes: string[] = [];
  if (pages > 1) notes.push(`ページが ${pages} つあります。最初のページだけ描きました`);

  const byRaw = new Map<string, RawCell>();
  for (const c of readCells(model)) {
    if (byRaw.has(c.id)) {
      if (!notes.includes(DUPLICATE_NOTE)) notes.push(DUPLICATE_NOTE);
      continue;
    }
    byRaw.set(c.id, c);
  }

  // 親の鎖：存在しない親は、最上位として扱う。循環・深すぎる入れ子は、エラー
  const parentOf = (c: RawCell): RawCell | null => (c.parent !== null ? (byRaw.get(c.parent) ?? null) : null);
  let orphans = 0;
  for (const c of byRaw.values()) {
    const seen = new Set<string>([c.id]);
    let depth = 0;
    for (let p = parentOf(c); p; p = parentOf(p)) {
      if (seen.has(p.id)) throw new DrawioError('親子関係が循環しています');
      seen.add(p.id);
      if (++depth > LIMITS.depth) throw new DrawioError(`入れ子が深すぎます（上限 ${LIMITS.depth}）`);
    }
    if (c.parent !== null && c.parent !== '' && !byRaw.has(c.parent)) orphans++;
  }
  if (orphans > 0) notes.push(`存在しない親を指すセルが ${orphans} 個あります（最上位として描きました）`);

  const isLayer = (c: RawCell): boolean => !c.vertex && !c.edge;

  // 見えるか：自分と、親の鎖が `visible`
  const visible = (c: RawCell): boolean => {
    for (let p: RawCell | null = c; p; p = parentOf(p)) if (!p.visible) return false;
    return true;
  };

  // 絶対座標：頂点の親（頂点）の左上からの相対。レイヤー・線が親なら、原点
  const rects = new Map<string, Rect>();
  const originOf = (c: RawCell): Pt => {
    const p = parentOf(c);
    if (!p || isLayer(p) || p.edge) return { x: 0, y: 0 };
    const { x, y } = rectOf(p);
    return { x, y };
  };
  const rectOf = (c: RawCell): Rect => {
    const hit = rects.get(c.id);
    if (hit) return hit;
    const g = c.geometry;
    const o = originOf(c);
    const r = { x: o.x + (g?.x ?? 0), y: o.y + (g?.y ?? 0), w: Math.max(0, g?.w ?? 0), h: Math.max(0, g?.h ?? 0) };
    rects.set(c.id, r);
    return r;
  };

  const styles = new Map<string, Style>();
  const styleOf = (c: RawCell): Style => {
    const hit = styles.get(c.id);
    if (hit) return hit;
    const s = parseStyle(c.style);
    styles.set(c.id, s);
    return s;
  };

  const unsupported = new Set<string>();
  const shapeOf = (st: Style): ShapeKind => {
    const named = (st.str('shape') ?? '').toLowerCase();
    const key = named || (st.bare.find((b) => SHAPES.has(b)) ?? '');
    if (!key) return 'rect';
    const hit = SHAPES.get(key);
    if (hit) return hit;
    if (/^[\w.-]{1,40}$/.test(key) && unsupported.size < 8) unsupported.add(key);
    return 'rect';
  };

  const vertexOf = (c: RawCell): DxVertex => {
    const st = styleOf(c);
    const p = parentOf(c);
    const g = c.geometry;
    const onEdge = p?.edge && g?.relative ? { edge: p.id, x: g.x, y: g.y, offset: g.offset } : null;
    return {
      kind: 'vertex',
      id: c.id,
      text: labelOf(c.value, st),
      style: st,
      shape: shapeOf(st),
      rect: onEdge ? { x: 0, y: 0, w: g?.w ?? 0, h: g?.h ?? 0 } : rectOf(c),
      container: p && !isLayer(p) && !p.edge ? p.id : null,
      onEdge,
    };
  };

  const edgeOf = (c: RawCell): DxEdge => {
    const st = styleOf(c);
    const g = c.geometry;
    const o = originOf(c);
    const absolute = (p: Pt | null | undefined): Pt | null => (p ? { x: o.x + p.x, y: o.y + p.y } : null);
    return {
      kind: 'edge',
      id: c.id,
      text: labelOf(c.value, st),
      style: st,
      source: c.source && byRaw.has(c.source) ? c.source : null,
      target: c.target && byRaw.has(c.target) ? c.target : null,
      sourcePoint: absolute(g?.sourcePoint),
      targetPoint: absolute(g?.targetPoint),
      points: (g?.points ?? []).map((p) => ({ x: o.x + p.x, y: o.y + p.y })),
      label: { x: g?.x ?? 0, y: g?.y ?? 0, offset: g?.offset ?? { x: 0, y: 0 } },
    };
  };

  // 描く順：レイヤーごとに、頂点（親が先・定義の順）→ 線。レイヤーは、定義の順。最上位（親がない・見つからない）のレイヤーでないセルは、最初に
  const kids = new Map<string, RawCell[]>();
  for (const c of byRaw.values()) {
    const pid = parentOf(c)?.id ?? '';
    const list = kids.get(pid);
    if (list) list.push(c);
    else kids.set(pid, [c]);
  }
  const items: DxItem[] = [];
  const byId = new Map<string, DxItem>();
  const emit = (item: DxItem): void => {
    items.push(item);
    byId.set(item.id, item);
  };
  const walk = (c: RawCell, edges: RawCell[]): void => {
    if (!visible(c)) return;
    if (c.edge) {
      edges.push(c);
      return;
    }
    if (c.vertex && !parentOf(c)?.edge) emit(vertexOf(c)); // 線の上のラベルは、線のあとで
    for (const k of kids.get(c.id) ?? []) walk(k, edges);
  };
  const emitLayer = (cells: readonly RawCell[]): void => {
    const edges: RawCell[] = [];
    for (const c of cells) walk(c, edges);
    for (const e of edges) {
      emit(edgeOf(e));
      for (const k of kids.get(e.id) ?? []) if (k.vertex && visible(k)) emit(vertexOf(k));
    }
  };
  const top = kids.get('') ?? [];
  emitLayer(top.filter((c) => !isLayer(c)));
  for (const root of top.filter(isLayer)) {
    // ルート（`0`）の子のレイヤーごとに。レイヤーでないセルが、直接ぶら下がっていれば、それはまとめて 1 つのレイヤー
    const direct: RawCell[] = [];
    for (const k of kids.get(root.id) ?? []) {
      if (isLayer(k)) emitLayer(kids.get(k.id) ?? []);
      else direct.push(k);
    }
    if (direct.length > 0) emitLayer(direct);
  }

  for (const u of unsupported) notes.push(`未対応の図形（${u}）は、四角で描きました`);
  return { items, byId, notes };
}

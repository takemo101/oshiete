// 名前（一意）か id で指す：`id` が先、なければ名前の一致。0 件・複数件の判定だけ（一覧の取得・エラー文・返す値は、各コマンドが持つ）。

export type RefMatch<T> =
  | { readonly kind: 'one'; readonly item: T }
  | { readonly kind: 'none' }
  | { readonly kind: 'many' };

export function matchByIdOrName<T extends { readonly id: string; readonly name: string }>(
  items: readonly T[],
  ref: string,
): RefMatch<T> {
  const byId = items.filter((i) => i.id === ref);
  const hits = byId.length > 0 ? byId : items.filter((i) => i.name === ref);
  const [first] = hits;
  if (first === undefined) return { kind: 'none' };
  return hits.length === 1 ? { kind: 'one', item: first } : { kind: 'many' };
}

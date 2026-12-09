// 一覧を描き直しても、フォーカスを失わない。
// 確認・フォームのモーダルは、閉じるとき、押した行のボタンへフォーカスを戻す。そのあと、一覧が読み直されて描き直されると、
// そのボタンは消えて、フォーカスは `body` に落ちる（キーボードの人は、頭から辿り直し）。描き直しの前後で、同じ行の同じ位置の操作へ戻す。
// その行が消えた（削除）ときは、`fallback`（一覧の外の、次の操作：追加のボタン・見出し）へ。
const CONTROLS = 'a[href], button';

const rowsOf = (container: HTMLElement, rowAttr: string): HTMLElement[] => [
  ...container.querySelectorAll<HTMLElement>(`[${rowAttr}]`),
];

export function redrawKeepingFocus(
  container: HTMLElement,
  /** 行の目印（例：`data-invite`。値が、行の識別子） */
  rowAttr: string,
  redraw: () => void,
  fallback: () => HTMLElement | null | undefined,
): void {
  const active = document.activeElement;
  const had = active instanceof HTMLElement && container.contains(active);
  const row = had ? active.closest<HTMLElement>(`[${rowAttr}]`) : null;
  const key = row?.getAttribute(rowAttr) ?? undefined;
  const index = row === null ? -1 : [...row.querySelectorAll<HTMLElement>(CONTROLS)].indexOf(active as HTMLElement);
  redraw();
  if (!had) return;
  const next = rowsOf(container, rowAttr).find((r) => r.getAttribute(rowAttr) === key);
  (next?.querySelectorAll<HTMLElement>(CONTROLS)[index] ?? fallback())?.focus();
}

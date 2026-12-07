// 設定・公開の 1 まとまり：左に見出しと説明、右に操作（広い画面）。狭い画面では、見出しの下に操作。
// カードの左右の端は、いつも画面の列（--admin-max）と同じ（一覧のカードと同じ幅）。
import { el } from '../element';

export function settingCard(
  head: { readonly title: string; readonly lead?: string; readonly no?: number },
  ...body: readonly Node[]
): HTMLElement {
  return el(
    'section',
    { class: 'card setting' },
    el(
      'div',
      { class: 'setting-head' },
      el(
        'h3',
        { class: 'setting-title' },
        head.no !== undefined && el('span', { class: 'step-no num', 'aria-hidden': 'true' }, String(head.no)),
        head.title,
      ),
      head.lead !== undefined && el('p', { class: 'setting-lead' }, head.lead),
    ),
    el('div', { class: 'setting-body' }, ...body),
  );
}

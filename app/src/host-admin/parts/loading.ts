// 読み込み中の、静かな骨組み（`opacity` だけで脈打つ）。
import { el } from '../element';

const block = (cls: string): HTMLElement => el('span', { class: `sk ${cls}` });

export function skeleton(rows: number): HTMLElement {
  return el(
    'div',
    { class: 'skeleton', role: 'status', 'aria-label': '読み込んでいます' },
    ...Array.from({ length: rows }, () =>
      el('div', { class: 'sk-card' }, block('sk-title'), block('sk-line'), block('sk-line short')),
    ),
  );
}

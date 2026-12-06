import { el } from '../element';
import { icon } from '../icons';
import type { Label } from '../labels';

/** 状態の札：色だけでなく、記号と文字でも伝える */
export const statusChip = (label: Label): HTMLElement =>
  el('span', { class: `chip chip-${label.tone}` }, icon(label.icon, 14), label.text);

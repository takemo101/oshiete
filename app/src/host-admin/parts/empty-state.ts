import { el } from '../element';

/** 空の状態：何がないかと、次の一手 */
export const emptyState = (title: string, body: string, action?: Node): HTMLElement =>
  el('div', { class: 'empty' }, el('h3', {}, title), el('p', { class: 'muted' }, body), action);

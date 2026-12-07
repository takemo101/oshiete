// 値の入力欄＋コピーのボタン（秘密でないもの：回答者の URL など）。
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';

export function copyRow(label: string, value: string, buttonLabel: string, ctx: AdminContext): HTMLElement {
  const input = el('input', {
    type: 'text',
    readonly: true,
    value,
    'aria-label': label,
    class: 'input copy-input',
    autocomplete: 'off',
  });
  const status = el('span', { class: 'copy-status', role: 'status' });
  const button = on(
    el('button', { type: 'button', class: 'btn outline' }, icon('copy', 16), buttonLabel),
    'click',
    () => {
      input.select();
      void ctx.copyText(value).then((copied) => {
        status.textContent = copied ? 'コピーしました' : 'コピーできませんでした。欄を選んで、手でコピーしてください';
      });
    },
  );
  return el(
    'div',
    { class: 'copy-row' },
    el('span', { class: 'field-label' }, label),
    el('div', { class: 'copy-line' }, input, button),
    status,
  );
}

import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';

/** 回答者の URL をコピーする（コピーしたことは、短い知らせで伝える） */
export function copyUrlButton(
  id: string,
  ctx: AdminContext,
  cls = 'btn outline sm',
  label = '回答用の URL をコピー',
): HTMLElement {
  return on(el('button', { type: 'button', class: cls }, icon('copy', 16), label), 'click', () => {
    void ctx.copyText(ctx.respondentUrl(id)).then((copied) => {
      ctx.toast(copied ? '回答用の URL をコピーしました' : `コピーできませんでした。URL：${ctx.respondentUrl(id)}`);
    });
  });
}

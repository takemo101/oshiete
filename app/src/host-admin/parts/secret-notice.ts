// 作った直後に 1 回だけ見せる URL・パスワード（コピーのボタンつき）。画面を離れると、DOM ごと消える（どこにも保存しない）。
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

export interface SecretNotice {
  readonly heading: string;
  readonly url: string | undefined;
  readonly password: string | undefined;
  /** パスワードを出さないときの説明（なし・変えていない など） */
  readonly passwordNote: string | undefined;
}

export function renderSecretNotice(notice: SecretNotice, ctx: AdminContext): HTMLElement {
  const root = el(
    'section',
    { class: 'card notice-card', 'aria-label': notice.heading },
    el('h3', { class: 'with-icon' }, icon('check', 20), notice.heading),
  );
  if (notice.url !== undefined) root.append(copyRow('回答者の URL', notice.url, 'URL をコピー', ctx));
  if (notice.password !== undefined) {
    root.append(
      copyRow('パスワード（この 1 回だけ表示）', notice.password, 'パスワードをコピー', ctx),
      el(
        'p',
        { class: 'banner banner-warn', role: 'note' },
        icon('alert', 18),
        el(
          'span',
          { class: 'banner-body' },
          'このパスワードは、もう表示できません。いま、コピーして、回答者に伝えてください。忘れたときは、パスワードを作り直します（これまでのパスワードでは、入れなくなります）。',
        ),
      ),
    );
  } else if (notice.passwordNote !== undefined) {
    root.append(el('p', { class: 'muted' }, notice.passwordNote));
  }
  return root;
}

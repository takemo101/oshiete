// アンケートのパスワード（作った直後・変えた直後に、1 回だけ表示する）：モーダルの中身（parts/secret-modal.ts）。
// パスワードは、この関数の変数にだけ持ち、閉じたら捨てる。
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import type { SecretSpec } from './secret-modal';

export interface IssuedPasswordInput {
  readonly heading: string;
  readonly password: string;
}

export function issuedPasswordSecret(spec: IssuedPasswordInput, ctx: AdminContext): SecretSpec {
  return {
    heading: spec.heading,
    confirmText:
      '閉じると、このパスワードは、二度と表示されません。コピーは、お済みですか？ 忘れたときは、パスワードを作り直します（これまでのパスワードでは、入れなくなります）。',
    build: (handle) => {
      let password: string | undefined = spec.password;
      const status = el('p', { class: 'copy-status', role: 'status' });
      const input = el('input', {
        type: 'text',
        readonly: true,
        class: 'input copy-input',
        'aria-label': 'パスワード（この 1 回だけ表示）',
        autocomplete: 'off',
      });
      input.value = spec.password;
      handle.onDispose(() => {
        password = undefined;
        input.value = '';
      });
      const nodes: Node[] = [
        el(
          'p',
          { class: 'banner banner-warn', role: 'note' },
          icon('alert', 18),
          el(
            'span',
            { class: 'banner-body' },
            el('strong', {}, 'このパスワードは、いま 1 回しか表示されません。閉じると、二度と表示されません。'),
            el('span', {}, 'コピーして、回答者に伝えてください。'),
          ),
        ),
      ];
      nodes.push(
        el(
          'div',
          { class: 'copy-row' },
          el('span', { class: 'field-label' }, 'パスワード（この 1 回だけ表示）'),
          el(
            'div',
            { class: 'copy-line' },
            input,
            on(
              el('button', { type: 'button', class: 'btn outline' }, icon('copy', 16), 'パスワードをコピー'),
              'click',
              () => {
                const value = password;
                if (value === undefined) return;
                input.select();
                void ctx.copyText(value).then((copied) => {
                  if (copied) handle.markDone();
                  status.textContent = copied
                    ? 'パスワードをコピーしました'
                    : 'コピーできませんでした。欄を選んで、手でコピーしてください';
                });
              },
            ),
          ),
          status,
        ),
      );
      return nodes;
    },
  };
}

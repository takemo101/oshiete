// アンケートのパスワード（作った直後・変えた直後に、1 回だけ表示する）：モーダルの中身（parts/secret-modal.ts）。
// パスワードの保持・コピー・破棄は、secretField（parts/secret-field.ts）。
import type { AdminContext } from '../context';
import { el } from '../element';
import { icon } from '../icons';
import { secretField } from './secret-field';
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
      const field = secretField(
        {
          secret: spec.password,
          ariaLabel: 'パスワード（この 1 回だけ表示）',
          copyLabel: 'パスワードをコピー',
          copiedText: 'パスワードをコピーしました',
        },
        ctx,
        handle,
      );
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
          el('div', { class: 'copy-line' }, field.input, field.copyButton),
          field.status,
        ),
      );
      return nodes;
    },
  };
}

// 単一の秘密を、読み取り専用の欄に見せて、コピーさせる部品（API キー・パスワード）。
// 秘密は、この関数の変数（`current()`）にだけ持ち、閉じたら（`onDispose`）捨てる：変数も、欄の値も、空にする。
// コピーに成功したら、「済み」にする（確認なしで閉じられる）。失敗したら、手でコピーする案内を出す。
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import type { SecretHandle } from './secret-modal';

export interface SecretField {
  readonly input: HTMLInputElement;
  readonly copyButton: HTMLButtonElement;
  /** コピー・保存の結果を、読み上げる領域 */
  readonly status: HTMLElement;
  /** まだ持っている秘密（閉じたら、undefined） */
  current(): string | undefined;
}

export function secretField(
  spec: {
    readonly secret: string;
    /** 欄の ARIA 名（例：API キー（この 1 回だけ表示）） */
    readonly ariaLabel: string;
    readonly copyLabel: string;
    /** コピーできたときの文 */
    readonly copiedText: string;
  },
  ctx: AdminContext,
  handle: SecretHandle,
): SecretField {
  let secret: string | undefined = spec.secret;
  const status = el('p', { class: 'copy-status', role: 'status' });
  const input = el('input', {
    type: 'text',
    readonly: true,
    class: 'input copy-input',
    'aria-label': spec.ariaLabel,
    autocomplete: 'off',
  });
  input.value = spec.secret;
  handle.onDispose(() => {
    secret = undefined;
    input.value = '';
  });
  const copyButton = on(
    el('button', { type: 'button', class: 'btn outline' }, icon('copy', 16), spec.copyLabel),
    'click',
    () => {
      const value = secret;
      if (value === undefined) return;
      input.select();
      void ctx.copyText(value).then((copied) => {
        if (copied) handle.markDone();
        status.textContent = copied ? spec.copiedText : 'コピーできませんでした。欄を選んで、手でコピーしてください';
      });
    },
  );
  return { input, copyButton, status, current: () => secret };
}

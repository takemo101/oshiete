import { el } from '../element';
import { segmented } from './segmented';

export interface PasswordChoice {
  readonly password?: string;
  readonly noPassword?: true;
}

export interface PasswordField {
  readonly node: HTMLElement;
  /** 選びの内容。「自分で決める」で空欄なら、メッセージ（失敗） */
  /** 入力を、最初の状態に戻す（決めたパスワードを、画面に残さない） */
  reset(): void;
  read(): { readonly ok: true; readonly choice: PasswordChoice } | { readonly ok: false; readonly message: string };
}

type Mode = 'auto' | 'custom' | 'none';

/** 回答者のパスワードの入力：自動で作る（空欄）・自分で決める・パスワードなし */
export function passwordField(radioName: string): PasswordField {
  const mode = segmented<Mode>({
    name: radioName,
    legend: '回答者のパスワード',
    value: 'auto',
    options: [
      {
        value: 'auto',
        title: '自動で作る',
        note: '作ったあとに、1 回だけ表示します。コピーして、回答者に伝えてください。',
        icon: 'lock',
      },
      { value: 'custom', title: '自分で決める', note: '決めたものを、回答者に伝えてください。' },
      { value: 'none', title: 'パスワードなし', note: 'URL を知っていれば、誰でも入れます。' },
    ],
  });
  const text = el('input', {
    type: 'text',
    class: 'input',
    autocomplete: 'off',
    'aria-label': '新しいパスワード',
    placeholder: '回答者に伝えるパスワード',
    hidden: true,
  });
  mode.onChange((value) => {
    text.hidden = value !== 'custom';
    if (value === 'custom') text.focus();
  });
  return {
    node: el('div', { class: 'field' }, mode.node, text),
    reset: () => {
      text.value = '';
      mode.set('auto');
    },
    read: () => {
      switch (mode.value()) {
        case 'none':
          return { ok: true, choice: { noPassword: true } };
        case 'auto':
          return { ok: true, choice: {} };
        case 'custom':
          return text.value.trim() === ''
            ? { ok: false, message: 'パスワードを入れてください。' }
            : { ok: true, choice: { password: text.value } };
      }
    },
  };
}

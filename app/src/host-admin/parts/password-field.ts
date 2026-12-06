import { el, on } from '../element';

export interface PasswordChoice {
  readonly password?: string;
  readonly noPassword?: true;
}

export interface PasswordField {
  readonly node: HTMLElement;
  /** 選びの内容。「自分で決める」で空欄なら、メッセージ（失敗） */
  read(): { readonly ok: true; readonly choice: PasswordChoice } | { readonly ok: false; readonly message: string };
}

/** 回答者のパスワードの入力：自動で作る（空欄）・自分で決める・パスワードなし */
export function passwordField(radioName: string): PasswordField {
  const auto = el('input', { type: 'radio', name: radioName, value: 'auto', checked: true });
  const custom = el('input', { type: 'radio', name: radioName, value: 'custom' });
  const none = el('input', { type: 'radio', name: radioName, value: 'none' });
  const text = el('input', {
    type: 'text',
    class: 'input',
    autocomplete: 'off',
    'aria-label': '新しいパスワード',
    disabled: true,
  });
  const choice = (input: HTMLInputElement, title: string, note: string): HTMLElement =>
    el('label', { class: 'choice' }, input, el('span', {}, el('strong', {}, title), el('small', {}, note)));
  const sync = (): void => {
    text.disabled = !custom.checked;
    if (custom.checked) text.focus();
  };
  for (const radio of [auto, custom, none]) on(radio, 'change', sync);
  const node = el(
    'fieldset',
    { class: 'fieldset' },
    el('legend', {}, '回答者のパスワード'),
    choice(auto, '自動で作る', '作ったあとに、1 回だけ表示します'),
    choice(custom, '自分で決める', '決めたものを、回答者に伝えてください'),
    el('div', { class: 'indent' }, text),
    choice(none, 'パスワードなし', 'URL を知っていれば、誰でも入れます'),
  );
  return {
    node,
    read: () => {
      if (none.checked) return { ok: true, choice: { noPassword: true } };
      if (!custom.checked) return { ok: true, choice: {} };
      const value = text.value;
      return value.trim() === ''
        ? { ok: false, message: 'パスワードを入れてください。' }
        : { ok: true, choice: { password: value } };
    },
  };
}

// キー操作の語彙：日本語入力の変換中か、文字を打つ場所か。ページのキー・compare・拡大ビューアが、同じ判定を使う。

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'range', 'file']);

/** 日本語入力の変換中（Enter・Esc は、変換のために使われている） */
export const isComposing = (e: { readonly isComposing?: boolean; readonly keyCode?: number }): boolean =>
  e.isComposing === true || e.keyCode === 229;

/** 文字を打つ場所（入力欄・テキストエリア・選択・contenteditable）か。そこでは、1 文字のショートカットを効かせない */
export const isTextual = (el: EventTarget | null): boolean =>
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type)) ||
  (el instanceof HTMLElement && el.isContentEditable);

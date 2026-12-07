// 1 回だけ表示する秘密（API キー・招待の URL）を見せるモーダル。ネイティブの <dialog>＋showModal()（フォーカスの閉じ込め・背景の不活性・aria-modal）。
// ヘッダー（題・成功の印）固定／本文（スクロール）／フッター固定（主な操作）。
// 閉じる操作（[閉じる]・Esc・背景のクリック）は、コピーか保存が済んでいなければ、フッターの確認に切り替える（フォーカスは「戻る」）。
// 閉じたら、DOM から外し、中身が持つ秘密を捨てさせる（`onDispose`）。
import { el, on } from '../element';
import { icon } from '../icons';

export interface SecretHandle {
  /** コピーか保存を済ませた（以後、確認なしで閉じられる） */
  markDone(): void;
  /** 閉じるときに、秘密を捨てる処理を登録する */
  onDispose(fn: () => void): void;
}

export interface SecretModalSpec {
  readonly heading: string;
  /** ダイアログを置く先（画面の要素。画面を離れると、ダイアログも消える） */
  readonly host: HTMLElement;
  /** 閉じたあとに、フォーカスを戻す先（押したボタン） */
  readonly opener: () => HTMLElement | null | undefined;
  /** 閉じる前の確認の文 */
  readonly confirmText: string;
  readonly build: (handle: SecretHandle) => readonly Node[];
  /** 閉じたあと（呼び出し側が、持っていた参照を捨てる） */
  readonly onClose?: () => void;
}

let sequence = 0;

export function openSecretModal(spec: SecretModalSpec): void {
  sequence += 1;
  const titleId = `secret-modal-title-${sequence}`;
  const disposers: (() => void)[] = [];
  let done = false;

  const dialog = el('dialog', { class: 'secret-modal', 'aria-labelledby': titleId, 'aria-modal': 'true' });
  const doneMark = el('span', { class: 'sm-done', role: 'status' });
  const closeButton = el('button', { type: 'button', class: 'btn primary' }, '閉じる');
  const actions = el('div', { class: 'sm-actions' }, doneMark, closeButton);
  const confirmHost = el('div', { class: 'sm-confirm', role: 'group', 'aria-label': '閉じる前の確認', hidden: true });
  const handle: SecretHandle = {
    markDone: () => {
      done = true;
      doneMark.replaceChildren(icon('check', 16), 'コピー・保存済み');
    },
    onDispose: (fn) => void disposers.push(fn),
  };

  const close = (): void => {
    for (const dispose of disposers) dispose();
    disposers.length = 0;
    dialog.close();
    dialog.remove();
    spec.onClose?.();
    spec.opener()?.focus();
  };
  const backToDialog = (): void => {
    confirmHost.hidden = true;
    actions.hidden = false;
    closeButton.focus();
  };
  const askClose = (): void => {
    const keep = on(el('button', { type: 'button', class: 'btn outline' }, '戻る'), 'click', backToDialog);
    confirmHost.replaceChildren(
      el('p', {}, spec.confirmText),
      el(
        'div',
        { class: 'sm-actions' },
        keep,
        on(el('button', { type: 'button', class: 'btn danger' }, '閉じる（二度と表示されません）'), 'click', close),
      ),
    );
    actions.hidden = true;
    confirmHost.hidden = false;
    keep.focus();
  };
  const requestClose = (): void => {
    if (done) {
      close();
      return;
    }
    if (confirmHost.hidden) askClose();
  };

  on(closeButton, 'click', requestClose);
  // Esc：すぐには閉じない（確認が出ているときは、「戻る」）
  on(dialog, 'cancel', (event) => {
    event.preventDefault();
    if (!confirmHost.hidden) backToDialog();
    else requestClose();
  });
  // 背景のクリック（ダイアログの中身には、余白がないので、dialog 自身が押されたときだけ）
  on(dialog, 'click', (event) => {
    if (event.target === dialog) requestClose();
  });

  dialog.append(
    el('div', { class: 'sm-head' }, icon('check', 20), el('h3', { id: titleId, class: 'sm-title' }, spec.heading)),
    el('div', { class: 'sm-body' }, ...spec.build(handle)),
    el('div', { class: 'sm-foot' }, actions, confirmHost),
  );
  spec.host.append(dialog);
  dialog.showModal();
  closeButton.focus();
}

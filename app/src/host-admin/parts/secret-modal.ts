// 1 回だけ表示する秘密（API キー・招待の URL・パスワード）の画面（モーダルの中身。土台は parts/modal.ts）。
// 閉じる操作（[閉じる]・Esc・背景のクリック）は、コピーか保存が済んでいなければ、フッターの確認に切り替える（フォーカスは「戻る」）。
// 閉じたら、DOM から外し、中身が持つ秘密を捨てさせる（`onDispose`）。
import { el, on } from '../element';
import { icon } from '../icons';
import { footGuard, type Modal, type ModalSpec, openModal } from './modal';

export interface SecretHandle {
  /** コピーか保存を済ませた（以後、確認なしで閉じられる） */
  markDone(): void;
  /** 閉じるときに、秘密を捨てる処理を登録する */
  onDispose(fn: () => void): void;
}

export interface SecretSpec {
  readonly heading: string;
  /** 閉じる前の確認の文 */
  readonly confirmText: string;
  readonly build: (handle: SecretHandle) => readonly Node[];
  /** 閉じたあと（呼び出し側が、持っていた参照を捨てる） */
  readonly onClose?: () => void;
}

/** いま開いているダイアログの中身を、秘密の表示に差し替える（フォームで作ったあと） */
export function showSecret(modal: Modal, spec: SecretSpec): void {
  const disposers: (() => void)[] = [];
  let done = false;

  const doneMark = el('span', { class: 'sm-done', role: 'status' });
  const closeButton = el('button', { type: 'button', class: 'btn primary' }, '閉じる');
  const actions = el('div', { class: 'sm-actions' }, doneMark, closeButton);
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
    modal.close();
    spec.onClose?.();
  };
  const guard = footGuard({
    actions,
    text: spec.confirmText,
    leaveLabel: '閉じる（二度と表示されません）',
    onLeave: close,
    backFocus: () => closeButton,
  });
  const requestClose = (): void => {
    if (done) close();
    else if (!guard.asking()) guard.ask();
  };
  on(closeButton, 'click', requestClose);

  modal.show({
    heading: spec.heading,
    size: 'lg',
    tone: 'ok',
    body: spec.build(handle),
    foot: [actions, guard.confirmHost],
    // Esc：すぐには閉じない（確認が出ているときは、「戻る」）
    onDismiss: () => (guard.asking() ? guard.back() : requestClose()),
    initialFocus: () => closeButton,
  });
}

/** 新しいダイアログで、秘密を見せる（再発行など、フォームを経ないとき） */
export function openSecret(where: ModalSpec, spec: SecretSpec): void {
  showSecret(openModal(where), spec);
}

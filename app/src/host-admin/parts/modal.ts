// モーダルのダイアログの共通の土台（確認・フォーム・1 回だけ表示する秘密が、すべて、これを使う）。
// ネイティブの <dialog>＋showModal()（フォーカスの閉じ込め・背景の不活性・aria-modal）。ヘッダー（題・印）固定／本文（スクロール）／フッター固定。
// 大きさ：sm（確認・小さな編集：最大 480px）・md（フォーム：最大 560px）・lg（秘密と接続の例：最大 720px）。狭い画面は、余白 8px。
// 同じダイアログの中身は、`show()` で差し替えられる（フォームで作ったら、そのまま、秘密の表示に切り替える）。
// Esc・背景のクリックは、いまの画面の `onDismiss` に渡す（閉じるか・確認を出すかは、画面が決める）。
import { el, on } from '../element';
import { type IconName, icon } from '../icons';

export type ModalSize = 'sm' | 'md' | 'lg';

export interface ModalScreen {
  readonly heading: string;
  readonly size: ModalSize;
  /** ヘッダーの印（既定：check） */
  readonly mark?: IconName;
  /** 印の色：ok（成功・既定）・danger（危険な操作）・neutral（フォーム） */
  readonly tone?: 'ok' | 'danger' | 'neutral';
  readonly body: readonly Node[];
  readonly foot: readonly Node[];
  /** Esc・背景のクリック */
  readonly onDismiss: () => void;
  /** 開いたとき（差し替えたとき）のフォーカス先 */
  readonly initialFocus: () => HTMLElement | null | undefined;
}

export interface Modal {
  readonly dialog: HTMLDialogElement;
  /** 中身を差し替える（ダイアログは、閉じない） */
  show(screen: ModalScreen): void;
  /** 閉じる（DOM から外し、フォーカスを戻す） */
  close(): void;
}

export interface ModalSpec {
  /** ダイアログを置く先（画面の要素。画面を離れると、ダイアログも消える） */
  readonly host: HTMLElement;
  /** 閉じたあとに、フォーカスを戻す先（押したボタン。描き直されたときのため、取り直せる形） */
  readonly opener: () => HTMLElement | null | undefined;
}

let sequence = 0;

export function openModal(spec: ModalSpec): Modal {
  sequence += 1;
  const titleId = `modal-title-${sequence}`;
  const dialog = el('dialog', { class: 'modal', 'aria-labelledby': titleId, 'aria-modal': 'true' });
  let dismiss: () => void = () => {};
  on(dialog, 'cancel', (event) => {
    event.preventDefault();
    dismiss();
  });
  // 背景のクリック（ダイアログの中身には、余白がないので、dialog 自身が押されたときだけ）
  on(dialog, 'click', (event) => {
    if (event.target === dialog) dismiss();
  });
  spec.host.append(dialog);
  dialog.showModal();
  return {
    dialog,
    show: (screen) => {
      dismiss = screen.onDismiss;
      dialog.className = `modal modal-${screen.size}`;
      dialog.replaceChildren(
        el(
          'div',
          { class: `sm-head sm-head-${screen.tone ?? 'ok'}` },
          icon(screen.mark ?? 'check', 20),
          el('h3', { id: titleId, class: 'sm-title' }, screen.heading),
        ),
        el('div', { class: 'sm-body' }, ...screen.body),
        el('div', { class: 'sm-foot' }, ...screen.foot),
      );
      screen.initialFocus()?.focus();
    },
    close: () => {
      dialog.close();
      dialog.remove();
      spec.opener()?.focus();
    },
  };
}

export interface Guard {
  /** フッターに、一緒に置く（確認の欄。はじめは、隠れている） */
  readonly confirmHost: HTMLElement;
  readonly asking: () => boolean;
  /** 確認を出す（フォーカスは、「戻る」） */
  ask(): void;
  /** 確認をやめて、元に戻る */
  back(): void;
}

/** 閉じる前の確認（フッターの中で、普段の操作の列を、確認に切り替える）。「戻る」にフォーカスを置く（誤って閉じないように） */
export function footGuard(spec: {
  /** 普段の操作の列（確認のあいだ、隠す） */
  readonly actions: HTMLElement;
  readonly text: string;
  /** 確認の中の、実行のボタンの文字（例：閉じる（二度と表示されません）） */
  readonly leaveLabel: string;
  readonly onLeave: () => void;
  /** 戻ったときの、フォーカス先 */
  readonly backFocus: () => HTMLElement | null | undefined;
}): Guard {
  const confirmHost = el('div', { class: 'sm-confirm', role: 'group', 'aria-label': '閉じる前の確認', hidden: true });
  const back = (): void => {
    confirmHost.hidden = true;
    spec.actions.hidden = false;
    spec.backFocus()?.focus();
  };
  return {
    confirmHost,
    asking: () => !confirmHost.hidden,
    back,
    ask: () => {
      const keep = on(el('button', { type: 'button', class: 'btn outline' }, '戻る'), 'click', back);
      confirmHost.replaceChildren(
        el('p', {}, spec.text),
        el(
          'div',
          { class: 'sm-actions' },
          keep,
          on(el('button', { type: 'button', class: 'btn danger' }, spec.leaveLabel), 'click', spec.onLeave),
        ),
      );
      spec.actions.hidden = true;
      confirmHost.hidden = false;
      keep.focus();
    },
  };
}

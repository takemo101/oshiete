// フォームのモーダル（作成・追加・小さな編集。土台は parts/modal.ts）。
// 初期のフォーカスは、最初の入力欄。実行中は、二重送信を防ぐ。失敗したら、モーダルの中に理由を出して、閉じない。
// Esc・背景・「やめる」：入力が（まだ送っていない内容で）あれば、フッターで確認する（やめると、入力が消える）。なければ、すぐ閉じる。
// 成功したら、`onSuccess` に、ダイアログ（`Modal`）を渡す：閉じるか、中身を差し替える（秘密の表示）。
import type { ApiResult, Failure } from '../client';
import { el, on } from '../element';
import { failureBanner, firstFailure } from './failure-banner';
import { footGuard, type Modal, type ModalSize, type ModalSpec, openModal } from './modal';

export interface FormModalSpec<T> extends ModalSpec {
  readonly heading: string;
  readonly size: Exclude<ModalSize, 'lg'>;
  /** 入力欄（フォームの中身） */
  readonly fields: readonly Node[];
  /** 実行のボタン（文字・無効の切り替えは、呼び出し側が行える） */
  readonly submit: HTMLButtonElement;
  /** 入力がある（やめると、消える） */
  readonly dirty: () => boolean;
  /** 送る前の検査：問題があれば、その文（送らない） */
  readonly validate?: () => string | undefined;
  readonly run: () => Promise<ApiResult<T>>;
  /** 失敗の表示の追加（該当の名前の一覧など） */
  readonly failure?: (failure: Failure) => HTMLElement;
  /** 成功：ダイアログを閉じるか、差し替える */
  readonly onSuccess: (value: T, modal: Modal) => void;
  /** 開いたときのフォーカス先 */
  readonly firstField: () => HTMLElement | null | undefined;
}

let sequence = 0;

export function openFormModal<T>(spec: FormModalSpec<T>): Modal {
  sequence += 1;
  const formId = `modal-form-${sequence}`;
  let busy = false;
  const message = el('div', { class: 'panel-message', 'aria-live': 'polite' });
  const form = el('form', { id: formId, class: 'modal-form', novalidate: true }, ...spec.fields, message);
  spec.submit.setAttribute('form', formId);
  spec.submit.type = 'submit';
  const cancel = el('button', { type: 'button', class: 'btn outline' }, 'やめる');
  const actions = el('div', { class: 'sm-actions' }, cancel, spec.submit);
  const guard = footGuard({
    actions,
    text: 'やめると、入力した内容は、消えます。',
    leaveLabel: 'やめる（入力が消えます）',
    onLeave: () => modal.close(),
    backFocus: spec.firstField,
  });

  const dismiss = (): void => {
    if (busy) return;
    if (guard.asking()) guard.back();
    else if (spec.dirty()) guard.ask();
    else modal.close();
  };
  on(cancel, 'click', () => {
    if (!busy && !guard.asking()) dismiss();
  });
  on(form, 'submit', (event) => {
    event.preventDefault();
    if (busy || spec.submit.disabled) return;
    const problem = spec.validate?.();
    if (problem !== undefined) {
      message.replaceChildren(failureBanner({ kind: 'shape', status: undefined, messages: [problem] }));
      return;
    }
    busy = true;
    const wasDisabled = spec.submit.disabled;
    spec.submit.disabled = true;
    cancel.disabled = true;
    spec.submit.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void spec.run().then((result) => {
      busy = false;
      spec.submit.removeAttribute('aria-busy');
      cancel.disabled = false;
      if (result.ok) {
        spec.onSuccess(result.value, modal);
        return;
      }
      spec.submit.disabled = wasDisabled;
      const failure = firstFailure(result.errors);
      message.replaceChildren(spec.failure?.(failure) ?? failureBanner(failure));
    });
  });

  const modal = openModal(spec);
  modal.show({
    heading: spec.heading,
    size: spec.size,
    mark: 'edit',
    tone: 'neutral',
    body: [form],
    foot: [actions, guard.confirmHost],
    onDismiss: dismiss,
    initialFocus: spec.firstField,
  });
  return modal;
}

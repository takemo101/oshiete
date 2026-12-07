// 取り消せない操作の確認（モーダル。土台は parts/modal.ts）。
// 初期のフォーカスは、安全なほう（入力欄があるときは入力欄・なければ「やめる」）。Esc・背景・「やめる」は、何も実行せずに閉じる。
// 実行中は、二重送信を防ぐ。失敗したら、モーダルの中に理由を出して、閉じない。成功したら、閉じて `done`。
import type { ApiResult } from '../client';
import { el, on } from '../element';
import { failureBanner, firstFailure } from './failure-banner';
import { type ModalSpec, openModal } from './modal';

export interface ConfirmSpec extends ModalSpec {
  readonly heading: string;
  readonly warning: string;
  /** これと同じ文字を打つまで、実行できない（なければ、打たない） */
  readonly expected: string | undefined;
  readonly actionLabel: string;
  readonly run: () => Promise<ApiResult<unknown>>;
  readonly done: () => void;
}

export function openConfirm(spec: ConfirmSpec): void {
  let busy = false;
  const message = el('div', { class: 'panel-message', 'aria-live': 'polite' });
  const typed = el('input', { type: 'text', class: 'input', autocomplete: 'off', spellcheck: 'false' });
  const action = el('button', { type: 'button', class: 'btn danger', disabled: true }, spec.actionLabel);
  const cancel = el('button', { type: 'button', class: 'btn outline' }, 'やめる');
  const matches = (): boolean => spec.expected === undefined || typed.value === spec.expected;
  action.disabled = !matches();

  const dismiss = (): void => {
    if (!busy) modal.close();
  };
  on(cancel, 'click', dismiss);
  on(typed, 'input', () => {
    action.disabled = !matches();
  });
  const execute = (): void => {
    if (busy || !matches()) return;
    busy = true;
    action.disabled = true;
    cancel.disabled = true;
    action.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void spec.run().then((result) => {
      busy = false;
      action.removeAttribute('aria-busy');
      cancel.disabled = false;
      if (result.ok) {
        modal.close();
        spec.done();
        return;
      }
      action.disabled = !matches();
      message.replaceChildren(failureBanner(firstFailure(result.errors)));
    });
  };
  on(action, 'click', execute);
  // 入力欄で Enter：一致しているときだけ、実行
  on(typed, 'keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      execute();
    }
  });

  const modal = openModal(spec);
  modal.show({
    heading: spec.heading,
    size: 'sm',
    mark: 'alert',
    tone: 'danger',
    body: [
      el('p', {}, spec.warning),
      ...(spec.expected === undefined
        ? []
        : [
            el(
              'label',
              { class: 'field-label-block' },
              el(
                'span',
                {},
                '確認のため、次の文字を、そのまま入力してください：',
                el('code', { class: 'code' }, spec.expected),
              ),
              typed,
            ),
          ]),
      message,
    ],
    foot: [el('div', { class: 'sm-actions' }, cancel, action)],
    onDismiss: dismiss,
    initialFocus: () => (spec.expected === undefined ? cancel : typed),
  });
}

import type { ApiResult } from '../client';
import { el, on } from '../element';
import { failureBanner, firstFailure } from './failure-banner';

export interface ConfirmSpec {
  readonly heading: string;
  readonly warning: string;
  /** これと同じ文字を打つまで、実行できない（なければ、打たない） */
  readonly expected: string | undefined;
  readonly actionLabel: string;
  readonly run: () => Promise<ApiResult<unknown>>;
  readonly done: () => void;
  readonly cancel: () => void;
}

/** 取り消せない操作の確認（ID を打つまで押せない）。モーダルでなく、その場に出す */
export function confirmPanel(spec: ConfirmSpec): HTMLFormElement {
  const message = el('div', { class: 'panel-message' });
  const typed = el('input', { type: 'text', class: 'input', autocomplete: 'off', spellcheck: 'false' });
  const action = el('button', { type: 'submit', class: 'btn danger', disabled: true }, spec.actionLabel);
  const cancel = on(el('button', { type: 'button', class: 'btn outline' }, 'やめる'), 'click', spec.cancel);
  const form = el(
    'form',
    { class: 'panel panel-danger', 'aria-label': spec.heading },
    el('h3', {}, spec.heading),
    el('p', {}, spec.warning),
    spec.expected !== undefined &&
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
    message,
    el('div', { class: 'actions' }, action, cancel),
  );
  const matches = (): boolean => spec.expected === undefined || typed.value === spec.expected;
  action.disabled = !matches();
  on(typed, 'input', () => {
    action.disabled = !matches();
  });
  on(form, 'keydown', (event) => {
    if (event.key === 'Escape') spec.cancel();
  });
  on(form, 'submit', (event) => {
    event.preventDefault();
    if (!matches()) return;
    action.disabled = true;
    action.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void spec.run().then((result) => {
      action.removeAttribute('aria-busy');
      if (result.ok) return spec.done();
      action.disabled = !matches();
      message.replaceChildren(failureBanner(firstFailure(result.errors)));
    });
  });
  return form;
}

import type { Failure } from '../client';
import { el, on } from '../element';
import { icon } from '../icons';

export const firstFailure = (errors: readonly Failure[]): Failure =>
  errors[0] ?? { kind: 'shape', status: undefined, messages: ['失敗しました。'] };

/** 失敗の表示（読み上げられる） */
export function failureBanner(failure: Failure, ...extra: readonly (Node | undefined)[]): HTMLElement {
  return el(
    'div',
    { class: 'banner banner-danger', role: 'alert' },
    icon('alert', 18),
    el('div', { class: 'banner-body' }, ...failure.messages.map((m) => el('p', {}, m)), ...extra),
  );
}

/** 画面の読み込みの失敗：理由と、もう一度の操作 */
export function failurePanel(failure: Failure, retry: () => void): HTMLElement {
  return failureBanner(
    failure,
    on(el('button', { type: 'button', class: 'btn outline sm' }, 'もう一度読み込む'), 'click', retry),
  );
}

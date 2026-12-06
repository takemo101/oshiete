import type { Failure } from '../client';
import { el } from '../element';

export const firstFailure = (errors: readonly Failure[]): Failure =>
  errors[0] ?? { kind: 'shape', status: undefined, messages: ['失敗しました。'] };

/** 失敗の表示（読み上げられる） */
export function failureBanner(failure: Failure, ...extra: readonly (Node | undefined)[]): HTMLElement {
  return el(
    'div',
    { class: 'banner banner-danger', role: 'alert' },
    ...failure.messages.map((m) => el('p', {}, m)),
    ...extra,
  );
}

export const loadingNote = (): HTMLElement => el('p', { class: 'muted', role: 'status' }, '読み込んでいます…');

import { formatDateTime, fromLocalInput, toLocalInput, untilLabel } from '../datetime';
import { el, on } from '../element';

/** 締め切りの入力。`read()`：ISO＝設定・`null`＝期限なし・`undefined`＝指定なし（変えない） */
export interface DeadlineField {
  readonly node: HTMLElement;
  read(): string | null | undefined;
}

/** `allowClear`：「期限なし」を選べる（状態の切り替え）。公開の画面では、空欄が「期限なし」 */
export interface DeadlineWording {
  readonly label?: string;
  readonly clearLabel?: string;
  /** 過ぎたあとの説明（既定：回答者は、読むだけになります） */
  readonly hint?: string;
}

export function deadlineField(
  current: string | null,
  allowClear: boolean,
  wording: DeadlineWording = {},
): DeadlineField {
  const input = el('input', { type: 'datetime-local', class: 'input', value: toLocalInput(current) });
  const clear = el('input', { type: 'checkbox' });
  const currentNote = current === null ? '' : `いまの期限：${formatDateTime(current)}（${untilLabel(current)}）`;
  const wrap = el(
    'div',
    { class: 'field' },
    el('label', { class: 'field-label-block' }, wording.label ?? '締め切り（任意）', input),
    allowClear && el('label', { class: 'check' }, clear, wording.clearLabel ?? '期限なし'),
    el(
      'p',
      { class: 'hint' },
      `${wording.hint ?? '過ぎると、回答者は読むだけになります'}（この端末の時刻）。${currentNote}`,
    ),
  );
  if (allowClear) {
    clear.checked = current === null;
    on(input, 'input', () => {
      if (input.value !== '') clear.checked = false;
    });
    on(clear, 'change', () => {
      if (clear.checked) input.value = '';
    });
  }
  return {
    node: wrap,
    read: () => {
      if (allowClear && clear.checked) return null;
      return fromLocalInput(input.value);
    },
  };
}

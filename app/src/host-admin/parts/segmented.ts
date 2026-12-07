// 並べて選ぶ 3 択（ラジオ）。選んだものの意味を、1 行で、下に出す。
import { el, on } from '../element';
import { type IconName, icon } from '../icons';

export interface SegOption<T extends string> {
  readonly value: T;
  readonly title: string;
  readonly note: string;
  readonly icon?: IconName;
}

export interface Segmented<T extends string> {
  readonly node: HTMLElement;
  value(): T;
  /** 選びを戻す（変更の通知もする） */
  set(value: T): void;
  /** 選びが変わったとき（初期表示では呼ばない） */
  onChange(handler: (value: T) => void): void;
}

export function segmented<T extends string>(spec: {
  readonly name: string;
  readonly legend: string;
  readonly options: readonly SegOption<T>[];
  readonly value: T;
  /** 選びの並びの class（既定は `seg`）。多いときは `seg seg-many`（狭くても、横に折り返す） */
  readonly className?: string;
}): Segmented<T> {
  const note = el('p', { class: 'seg-note', 'aria-live': 'polite' });
  const items = spec.options.map((o) => {
    const input = el('input', { type: 'radio', name: spec.name, value: o.value, class: 'seg-input' });
    input.checked = o.value === spec.value;
    const label = el(
      'label',
      { class: 'seg-item' },
      input,
      o.icon !== undefined && icon(o.icon, 16),
      el('span', {}, o.title),
    );
    return { option: o, input, label };
  });
  const current = (): SegOption<T> => items.find((i) => i.input.checked)?.option ?? spec.options[0] ?? invalidSpec();
  const refresh = (): void => {
    note.textContent = current().note;
  };
  const handlers: ((value: T) => void)[] = [];
  for (const item of items) {
    on(item.input, 'change', () => {
      refresh();
      for (const h of handlers) h(current().value);
    });
  }
  refresh();
  const node = el(
    'fieldset',
    { class: 'fieldset' },
    el('legend', { class: 'sr-only' }, spec.legend),
    el('div', { class: spec.className ?? 'seg' }, ...items.map((i) => i.label)),
    note,
  );
  return {
    node,
    value: () => current().value,
    set: (value) => {
      for (const item of items) item.input.checked = item.option.value === value;
      refresh();
      for (const h of handlers) h(current().value);
    },
    onChange: (h) => void handlers.push(h),
  };
}

function invalidSpec(): never {
  throw new Error('選びが空です');
}

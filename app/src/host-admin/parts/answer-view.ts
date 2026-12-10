// 回答の見せ方（shared/answers/view.ts の `AnswerView`）→ DOM。種類ごとの小さな関数＋網羅の switch。
// 回答者が書いた文字（自由記述・「その他」・意見・ピン・項目名）は、すべて `textContent`（el の文字）で出す。HTML としては読まない。
// 色だけに頼らない：はい／いいえは ✓／✕ と文字、メーターは「4 / 5（満足）」、配分は数値の凡例。幅・位置は CSSOM（インラインの style 属性は使わない）。
import { type AnswerView, type ShareItem, SWATCH_COUNT } from '../../shared/answers';
import { assertNever } from '../../shared/result';
import { el, on } from '../element';
import { icon } from '../icons';

const clamp = (n: number): number => Math.max(0, Math.min(1, n));
const percentOf = (fraction: number): string => `${Math.round(clamp(fraction) * 1000) / 10}%`;

/** 長い文字は、折りたたむ（行数）。Markdown としては、読まない */
const FOLD_LINES = 6;
const FOLD_CHARS = 280;

/** 自由記述の引用。長ければ、「続きを読む」で開く（開閉は、押した人の画面だけ） */
export function quoteText(text: string, className = 'av-quote'): HTMLElement {
  const body = el('p', { class: 'av-quote-text' }, text);
  const long = text.length > FOLD_CHARS || text.split('\n').length > FOLD_LINES;
  const node = el('blockquote', { class: className }, body);
  if (!long) return node;
  node.classList.add('is-folded');
  const toggle = el(
    'button',
    { type: 'button', class: 'btn ghost sm av-fold', 'aria-expanded': 'false' },
    '続きを読む',
  );
  on(toggle, 'click', () => {
    const open = node.classList.toggle('is-folded') === false;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '閉じる' : '続きを読む';
  });
  node.append(toggle);
  return node;
}

function chips(view: Extract<AnswerView, { kind: 'chips' }>): HTMLElement {
  return el(
    'div',
    { class: 'av av-chips-wrap' },
    el(
      'ul',
      { class: 'av-chips', 'aria-label': view.multiple ? `選んだもの（${view.items.length} 件）` : '選んだもの' },
      ...view.items.map((item) =>
        el('li', { class: item.other ? 'av-chip is-other' : 'av-chip' }, item.other ? '「その他」' : item.label),
      ),
    ),
    view.multiple && el('p', { class: 'av-count num' }, `${view.items.length} 件を選択`),
    view.other !== undefined &&
      view.other !== '' &&
      el('div', { class: 'av-other' }, el('span', { class: 'tag' }, '「その他」の内容'), quoteText(view.other)),
  );
}

function bool(view: Extract<AnswerView, { kind: 'bool' }>): HTMLElement {
  return el(
    'div',
    { class: 'av' },
    el(
      'span',
      { class: view.tone === 'positive' ? 'av-bool is-positive' : 'av-bool is-neutral' },
      icon(view.value ? 'check' : 'x', 18),
      view.label,
    ),
  );
}

function meter(view: Extract<AnswerView, { kind: 'meter' }>): HTMLElement {
  const steps = view.max - view.min + 1;
  const text = `${view.value} / ${view.max}${view.valueLabel !== undefined ? `（${view.valueLabel}）` : ''}`;
  const ticks = Array.from({ length: Math.min(steps, 11) }, (_, i) =>
    el('span', { class: 'av-tick', 'aria-hidden': 'true' }, steps <= 11 ? String(view.min + i) : ''),
  );
  const mark = el('span', { class: 'av-mark', 'aria-hidden': 'true' });
  mark.style.left = percentOf(view.position);
  const fill = el('span', { class: 'av-meter-fill', 'aria-hidden': 'true' });
  fill.style.width = percentOf(view.position);
  const track = el('div', { class: 'av-meter-track' }, fill, mark);
  const node = el(
    'div',
    {
      class: 'av av-meter',
      role: 'meter',
      'aria-valuemin': String(view.min),
      'aria-valuemax': String(view.max),
      'aria-valuenow': String(view.value),
      'aria-valuetext': text,
      'aria-label': '段階',
    },
    el('p', { class: 'av-meter-value num' }, text),
    track,
    steps <= 11 && el('div', { class: 'av-ticks num' }, ...ticks),
    (view.minLabel !== undefined || view.maxLabel !== undefined) &&
      el(
        'p',
        { class: 'av-meter-ends' },
        el('span', {}, `${view.min}：${view.minLabel ?? ''}`),
        el('span', {}, `${view.max}：${view.maxLabel ?? ''}`),
      ),
  );
  return node;
}

function ranking(view: Extract<AnswerView, { kind: 'ranking' }>): HTMLElement {
  return el(
    'div',
    { class: 'av' },
    el(
      'ol',
      { class: 'av-rank' },
      ...view.ranked.map((label, i) =>
        el(
          'li',
          { class: 'av-rank-item' },
          el('span', { class: 'av-badge num', 'aria-hidden': 'true' }, String(i + 1)),
          el('span', { class: 'av-rank-label' }, label),
        ),
      ),
    ),
    view.rest.length > 0 &&
      el('p', { class: 'av-rest' }, el('span', { class: 'tag' }, '順位なし'), view.rest.join('、')),
  );
}

const swatchClass = (item: ShareItem): string => `sw-${item.swatch % SWATCH_COUNT}`;

function shares(view: Extract<AnswerView, { kind: 'shares' }>): HTMLElement {
  const shown = view.items.filter((i) => i.value > 0);
  const stack = el(
    'div',
    {
      class: 'av-stack',
      role: 'img',
      'aria-label': `配分：${shown.map((i) => `${i.label} ${i.value}${view.unit}`).join('、')}`,
    },
    ...shown.map((item) => {
      const seg = el('span', { class: `av-seg ${swatchClass(item)}` });
      seg.style.flexGrow = String(Math.max(item.ratio, 0.0001));
      return seg;
    }),
  );
  if (view.sum < view.total) {
    const rest = el('span', { class: 'av-seg is-rest' });
    rest.style.flexGrow = String(Math.max((view.total - view.sum) / Math.max(view.total, view.sum), 0.0001));
    stack.append(rest);
  }
  return el(
    'div',
    { class: 'av' },
    el('p', { class: 'av-sum num' }, `合計 ${view.sum}${view.unit}（目標 ${view.total}${view.unit}）`),
    stack,
    el(
      'ul',
      { class: 'av-legend' },
      ...view.items.map((item) => {
        const bar = el('span', { class: `av-bar-fill ${swatchClass(item)}` });
        bar.style.width = percentOf(item.ratio);
        return el(
          'li',
          { class: item.value === 0 ? 'av-legend-item is-zero' : 'av-legend-item' },
          el('span', { class: `av-dot ${swatchClass(item)}`, 'aria-hidden': 'true' }),
          el('span', { class: 'av-legend-label' }, item.label),
          el('span', { class: 'av-legend-value num' }, `${item.value}${view.unit}`),
          el('span', { class: 'av-bar-track', 'aria-hidden': 'true' }, bar),
        );
      }),
    ),
  );
}

function table(view: Extract<AnswerView, { kind: 'table' }>): HTMLElement {
  return el(
    'div',
    { class: 'av' },
    el(
      'div',
      { class: 'av-table-wrap' },
      el(
        'table',
        { class: 'av-table' },
        el(
          'thead',
          {},
          el('tr', {}, el('th', { scope: 'col' }, ''), ...view.columns.map((c) => el('th', { scope: 'col' }, c))),
        ),
        el(
          'tbody',
          {},
          ...view.rows.map((row) =>
            el(
              'tr',
              {},
              el('th', { scope: 'row' }, row.label),
              ...view.columns.map((column) => {
                const chosen = row.cells.includes(column);
                return el(
                  'td',
                  { class: chosen ? 'is-chosen' : undefined, 'data-column': column },
                  chosen && icon('check', 16),
                  el('span', { class: 'sr-only' }, chosen ? '選んだ' : '選んでいない'),
                );
              }),
            ),
          ),
        ),
      ),
    ),
    // 狭い画面では、表を行ごとに積んで見せる（同じ内容。表は、CSS で隠す）
    el(
      'ul',
      { class: 'av-table-stack' },
      ...view.rows.map((row) =>
        el(
          'li',
          {},
          el('span', { class: 'av-table-row' }, row.label),
          row.cells.length === 0
            ? el('span', { class: 'muted' }, '未回答')
            : el('span', { class: 'av-chips' }, ...row.cells.map((c) => el('span', { class: 'av-chip' }, c))),
        ),
      ),
    ),
  );
}

function list(view: Extract<AnswerView, { kind: 'list' }>): HTMLElement {
  return el('ol', { class: 'av av-list' }, ...view.items.map((item) => el('li', {}, item)));
}

function scalar(view: Extract<AnswerView, { kind: 'scalar' }>): HTMLElement {
  return el(
    'p',
    { class: 'av av-scalar num' },
    el('span', { class: 'av-scalar-value' }, view.text),
    view.unit !== undefined && view.unit !== '' && el('span', { class: 'av-unit' }, view.unit),
  );
}

function compare(view: Extract<AnswerView, { kind: 'compare' }>): HTMLElement {
  return el(
    'div',
    { class: 'av av-compare' },
    view.chosen.length > 0 &&
      el(
        'ul',
        { class: 'av-chips', 'aria-label': '選んだ案' },
        ...view.chosen.map((c) => el('li', { class: 'av-chip' }, c)),
      ),
    view.opinions.length > 0 &&
      el(
        'div',
        { class: 'av-notes' },
        el('p', { class: 'av-subtitle' }, `案ごとの意見（${view.opinions.length} 件）`),
        el(
          'ul',
          { class: 'av-note-list' },
          ...view.opinions.map((o) =>
            el('li', {}, el('span', { class: 'tag' }, o.option), quoteText(o.text, 'av-quote is-small')),
          ),
        ),
      ),
    view.pins.length > 0 &&
      el(
        'div',
        { class: 'av-notes' },
        el('p', { class: 'av-subtitle' }, `ピン（${view.pins.length} 件）`),
        el(
          'ul',
          { class: 'av-note-list' },
          ...view.pins.map((p) =>
            el(
              'li',
              {},
              el('span', { class: 'tag' }, p.where === '' ? 'ピン' : p.where),
              quoteText(p.text, 'av-quote is-small'),
            ),
          ),
        ),
      ),
  );
}

/** 回答の中身。種類（`kind`）で網羅する */
export function renderAnswerView(view: AnswerView): HTMLElement {
  switch (view.kind) {
    case 'chips':
      return chips(view);
    case 'bool':
      return bool(view);
    case 'meter':
      return meter(view);
    case 'ranking':
      return ranking(view);
    case 'shares':
      return shares(view);
    case 'table':
      return table(view);
    case 'list':
      return list(view);
    case 'quote':
      return el('div', { class: 'av' }, quoteText(view.text));
    case 'scalar':
      return scalar(view);
    case 'compare':
      return compare(view);
    default:
      return assertNever(view);
  }
}

// 集計の図：横棒・縦の分布（ミニ・ヒストグラム）・表の濃淡。値は、いつも文字でも出す（色だけに頼らない）。
// 幅・高さ・濃さは CSSOM で設定する（インラインの style 属性は、CSP で使わない）。読み上げは、`role="img"` の aria-label の 1 文。
import { el } from '../element';

export type BarTone = 'top' | 'mid' | 'muted';

const clamp = (n: number): number => Math.max(0, Math.min(1, n));
const percentOf = (fraction: number): string => `${Math.round(clamp(fraction) * 1000) / 10}%`;

export interface BarSpec {
  readonly label: string;
  /** 0〜1（棒の長さ） */
  readonly fraction: number;
  readonly valueText: string;
  readonly tone: BarTone;
  /** 値が 0（文字を薄くする） */
  readonly empty?: boolean;
  /** 棒の下の補足（平均順位など） */
  readonly detail?: string;
}

/** 横棒 1 本 */
export function barRow(spec: BarSpec): HTMLElement {
  const fill = el('span', { class: `bar-fill bar-${spec.tone}` });
  fill.style.width = percentOf(spec.fraction);
  return el(
    'div',
    {
      class: spec.empty === true ? 'bar-row is-empty' : 'bar-row',
      role: 'img',
      'aria-label': `${spec.label}：${spec.valueText}${spec.detail === undefined ? '' : `。${spec.detail}`}`,
    },
    el('span', { class: 'bar-label' }, spec.label),
    el('span', { class: 'bar-track' }, fill),
    el('span', { class: 'bar-value num' }, spec.valueText),
    spec.detail !== undefined && el('span', { class: 'bar-detail num' }, spec.detail),
  );
}

export interface ColumnSpec {
  readonly label: string;
  readonly count: number;
  /** 最大の列を 1 とした高さ（0〜1） */
  readonly fraction: number;
  readonly valueText: string;
  readonly peak: boolean;
}

/** 縦の分布（scale など）：列ごとに、人数・棒・目盛り */
export function histogram(columns: readonly ColumnSpec[]): HTMLElement {
  return el(
    'div',
    { class: 'hist' },
    ...columns.map((c) => {
      const bar = el('span', { class: c.peak ? 'hist-bar bar-top' : 'hist-bar bar-mid' });
      bar.style.height = percentOf(c.fraction);
      return el(
        'div',
        {
          class: c.count === 0 ? 'hist-col is-empty' : 'hist-col',
          role: 'img',
          'aria-label': `${c.label}：${c.valueText}`,
        },
        el('span', { class: 'hist-count num' }, String(c.count)),
        el('span', { class: 'hist-well' }, bar),
        el('span', { class: 'hist-x num' }, c.label),
      );
    }),
  );
}

export interface HeatRow {
  readonly label: string;
  readonly cells: readonly { readonly label: string; readonly count: number; readonly text: string }[];
}

/** 行 × 列の人数の表：多いところほど濃く（濃さの上限は、文字が読める範囲） */
export function heatTable(caption: string, rows: readonly HeatRow[]): HTMLElement {
  const first = rows[0];
  if (first === undefined) return el('div');
  const max = Math.max(1, ...rows.flatMap((r) => r.cells.map((c) => c.count)));
  return el(
    'div',
    { class: 'table-scroll' },
    el(
      'table',
      { class: 'grid' },
      el('caption', { class: 'sr-only' }, caption),
      el(
        'thead',
        {},
        el('tr', {}, el('th', { scope: 'col' }, ''), ...first.cells.map((c) => el('th', { scope: 'col' }, c.label))),
      ),
      el(
        'tbody',
        {},
        ...rows.map((r) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, r.label),
            ...r.cells.map((c) => {
              const cell = el('td', { class: 'num heat' }, c.text);
              cell.style.setProperty('--heat', `${Math.round((c.count / max) * 40)}%`);
              return cell;
            }),
          ),
        ),
      ),
    ),
  );
}

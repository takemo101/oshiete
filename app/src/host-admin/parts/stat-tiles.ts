import { el } from '../element';

export interface Tile {
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly note?: string;
}

/** 大きな数字のタイル（回答者・提出・途中・提出率） */
export const statTiles = (tiles: readonly Tile[]): HTMLElement =>
  el(
    'dl',
    { class: 'tiles' },
    ...tiles.map((t) =>
      el(
        'div',
        { class: 'tile' },
        el('dt', {}, t.label),
        el(
          'dd',
          {},
          el('span', { class: 'tile-value num' }, t.value),
          t.unit !== undefined && el('span', { class: 'tile-unit' }, t.unit),
        ),
        t.note !== undefined && el('p', { class: 'tile-note num' }, t.note),
      ),
    ),
  );

// 画面の外観（OS の配色）。draw.io の図は、外観ごとに、色（`light-dark(a,b)`・標準の色のリテラル）を決めて描く：変わったら、描き直す。
import { useSyncExternalStore } from 'react';
import type { Theme } from './types';

const query = (): MediaQueryList | undefined => globalThis.matchMedia?.('(prefers-color-scheme: dark)');

const subscribe = (onChange: () => void): (() => void) => {
  const list = query();
  list?.addEventListener('change', onChange);
  return () => list?.removeEventListener('change', onChange);
};

const snapshot = (): Theme => (query()?.matches === true ? 'dark' : 'light');

export const useTheme = (): Theme => useSyncExternalStore(subscribe, snapshot, () => 'light');

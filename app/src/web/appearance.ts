// 画面の外観（ライト・ダーク・自動）を、React から読む。本体は shared/theme（管理画面と共有）。
// 図（mermaid・draw.io）は、`useAppearance`（いまの実効の外観）が変わると、描き直す。
import { useSyncExternalStore } from 'react';
import { browserTheme } from '../appearance/browser';
import type { Appearance, Theme } from '../shared';

const subscribe = (onChange: () => void): (() => void) => browserTheme().subscribe(onChange);

/** いまの設定（自動・ライト・ダーク） */
export const useThemeSetting = (): Theme =>
  useSyncExternalStore(
    subscribe,
    () => browserTheme().theme(),
    () => 'system',
  );

/** いま描く外観（自動のときは、OS の配色。OS が変わっても追う） */
export const useAppearance = (): Appearance =>
  useSyncExternalStore(
    subscribe,
    () => browserTheme().appearance(),
    () => 'light',
  );

// ヘッダの「外観」ボタン：自動・ライト・ダークの 3 択のメニュー（`menu.ts`）。ボタンの絵は、いまの設定（自動＝画面・ライト＝太陽・ダーク＝月）。
import { invariant } from '../../shared/result';
import {
  THEME_LABELS,
  THEME_MENU_LABEL,
  THEME_SAVE_FAULT_MESSAGE,
  THEMES,
  type Theme,
  type ThemeController,
} from '../../shared/theme';
import type { IconName } from '../icons';
import { icon } from '../icons';
import { type MenuItem, menuButton } from './menu';

const THEME_ICONS: Readonly<Record<Theme, IconName>> = { system: 'auto', light: 'sun', dark: 'moon' };

export interface ThemeMenu {
  readonly node: HTMLElement;
  /** 外観の変化の購読を外す */
  readonly stop: () => void;
}

export function themeMenu(theme: ThemeController, notify: (message: string) => void): ThemeMenu {
  const items: MenuItem[] = THEMES.map((t) => ({
    label: THEME_LABELS[t],
    icon: THEME_ICONS[t],
    checked: () => theme.theme() === t,
    run: () => {
      // 保存できなくても、この画面では切り替わっている
      if (!theme.set(t).ok) notify(THEME_SAVE_FAULT_MESSAGE);
    },
  }));
  const root = menuButton(THEME_MENU_LABEL, items, THEME_ICONS[theme.theme()]);
  const button = root.querySelector('button');
  invariant(button, '外観のボタンを作れませんでした');
  button.setAttribute('title', THEME_MENU_LABEL);
  const reflect = (): void => {
    button.replaceChildren(icon(THEME_ICONS[theme.theme()], 18));
    button.setAttribute('aria-label', `${THEME_MENU_LABEL}（${THEME_LABELS[theme.theme()]}）`);
  };
  reflect();
  return { node: root, stop: theme.subscribe(reflect) };
}

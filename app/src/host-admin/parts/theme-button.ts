// ヘッダの「外観」ボタン：絵は 1 つ。押すたびに、システム（自動）→ ライト → ダーク → システム と巡る。
// 絵は、いまの選び（システム＝モニター・ライト＝太陽・ダーク＝月）。システムのときは、いま描いている外観も、名前に言う。
import {
  nextTheme,
  THEME_SAVE_FAULT_MESSAGE,
  type Theme,
  type ThemeController,
  themeButtonLabel,
} from '../../shared/theme';
import { el, on } from '../element';
import { type IconName, icon } from '../icons';

const THEME_ICONS: Readonly<Record<Theme, IconName>> = { system: 'auto', light: 'sun', dark: 'moon' };

export interface ThemeButton {
  readonly node: HTMLButtonElement;
  /** 外観の変化の購読を外す */
  readonly stop: () => void;
}

export function themeButton(theme: ThemeController, notify: (message: string) => void): ThemeButton {
  const button = el('button', { type: 'button', class: 'icon-btn theme-btn' });
  const reflect = (): void => {
    const label = themeButtonLabel(theme.theme(), theme.appearance());
    button.replaceChildren(icon(THEME_ICONS[theme.theme()], 18));
    button.setAttribute('title', label);
    button.setAttribute('aria-label', label);
    button.setAttribute('data-theme-mode', theme.theme());
  };
  on(button, 'click', () => {
    // 保存できなくても、この画面では切り替わっている
    if (!theme.set(nextTheme(theme.theme())).ok) notify(THEME_SAVE_FAULT_MESSAGE);
  });
  reflect();
  return { node: button, stop: theme.subscribe(reflect) };
}

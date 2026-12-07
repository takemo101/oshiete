// ヘッダの「外観」ボタン：絵は 1 つ。押すたびに、システム（自動）→ ライト → ダーク → システム と巡る。
// 絵は、いまの選び（システム＝モニター・ライト＝太陽・ダーク＝月）。システムのときは、いま描いている外観も、名前に言う。
import type { ReactNode } from 'react';
import { browserTheme } from '../../../appearance/browser';
import { nextTheme, THEME_SAVE_FAULT_MESSAGE, type Theme, themeButtonLabel } from '../../../shared';
import { useAppearance, useThemeSetting } from '../../appearance';
import { useAppStore } from '../../store/context';
import { MonitorIcon, MoonIcon, SunIcon } from './icons';

const ICONS: Readonly<Record<Theme, ReactNode>> = { system: <MonitorIcon />, light: <SunIcon />, dark: <MoonIcon /> };

export function ThemeButton() {
  const store = useAppStore();
  const theme = useThemeSetting();
  const appearance = useAppearance();
  const label = themeButtonLabel(theme, appearance);
  return (
    <button
      type="button"
      className="icon-btn theme-btn"
      title={label}
      aria-label={label}
      data-theme-mode={theme}
      onClick={() => {
        const saved = browserTheme().set(nextTheme(theme)); // 保存できなくても、この画面では切り替わっている
        if (!saved.ok) store.getState().notify(THEME_SAVE_FAULT_MESSAGE);
      }}
    >
      {ICONS[theme]}
    </button>
  );
}

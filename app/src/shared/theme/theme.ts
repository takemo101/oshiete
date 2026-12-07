// 外観（ライト・ダーク・自動）。画面（アンケート）と管理画面が共有する、純粋な部分。
// - 設定（`Theme`）：system（既定・OS に合わせる）／light／dark。
// - 実効の外観（`Appearance`）：いま描く色（light か dark）。system のときは、OS の配色で決まる。
// - 保存：`localStorage` のキー `oshiete-theme`。値は light｜dark。system は、キーを消す。
// - 反映：`<html data-theme="light|dark">`。system は、属性を外す。

export type Theme = 'system' | 'light' | 'dark';
export type Appearance = 'light' | 'dark';

export const THEMES: readonly Theme[] = ['system', 'light', 'dark'];

export const THEME_STORAGE_KEY = 'oshiete-theme';
export const THEME_ATTRIBUTE = 'data-theme';

/** 3 択のラベル（アンケート画面の「⋯」メニュー・管理画面のメニュー） */
export const THEME_LABELS: Readonly<Record<Theme, string>> = {
  system: '自動（OS に合わせる）',
  light: 'ライト',
  dark: 'ダーク',
};
export const THEME_MENU_LABEL = '外観';

/** 保存された値・不明な値 → 設定。light・dark 以外は、system（保存の中身は、境界の外から来る） */
export function parseTheme(raw: unknown): Theme {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

/** `data-theme` に入れる値。system は、属性を外す（null） */
export const themeAttribute = (theme: Theme): Appearance | null => (theme === 'system' ? null : theme);

/** いま描く外観。system は、OS の配色（`systemDark`）に従う */
export function effectiveAppearance(theme: Theme, systemDark: boolean): Appearance {
  if (theme === 'system') return systemDark ? 'dark' : 'light';
  return theme;
}

/** 保存できなかったときの知らせ（切り替えは、いまの画面では効いている） */
export const THEME_SAVE_FAULT_MESSAGE = '外観を保存できません（この画面を開いている間だけ、有効です）';

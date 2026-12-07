// 外観の操作と保存。ブラウザの部品（`localStorage`・`<html>`・`matchMedia`）は、ポートで受ける（テストは、偽物に差し替える）。
// 保存できない環境（プライベート・file:// の制限など）でも、その場の切り替えは効く：保存の失敗は `Result` で返す。
import { fail, ok, type Result } from '../result';
import {
  type Appearance,
  effectiveAppearance,
  parseTheme,
  THEME_ATTRIBUTE,
  THEME_STORAGE_KEY,
  type Theme,
  themeAttribute,
} from './theme';

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ThemeRoot {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** OS の配色（`matchMedia('(prefers-color-scheme: dark)')` の、必要な部分） */
export interface SystemScheme {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

export interface ThemeEnv {
  /** 使えなければ null（保存せずに、その場の切り替えだけ効く） */
  readonly storage: ThemeStorage | null;
  readonly root: ThemeRoot;
  /** 取れなければ null（system は、light として扱う） */
  readonly system: SystemScheme | null;
}

/** 保存できなかった理由（文言は、画面が `THEME_SAVE_FAULT_MESSAGE` から作る） */
export type ThemeSaveFault = 'storage-unavailable';

export interface ThemeController {
  /** いまの設定（system・light・dark） */
  theme(): Theme;
  /** いま描く外観（system のときは、OS の配色） */
  appearance(): Appearance;
  /** 設定を変える：画面（`data-theme`）にすぐ反映し、保存する。保存できなくても、反映は効く */
  set(theme: Theme): Result<void, ThemeSaveFault>;
  /** 設定か外観が変わったときに呼ぶ（OS の配色が変わったとき〔system のとき〕も）。解除する関数を返す */
  subscribe(listener: () => void): () => void;
  /** 保存された設定を `<html>` に反映する（画面が描かれる前に 1 回）。OS の配色の変化も、追い始める */
  start(): void;
  /** `start` で付けた、OS の配色の購読を外す */
  stop(): void;
}

function readStored(storage: ThemeStorage | null): Theme {
  if (!storage) return 'system';
  try {
    return parseTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch (fault) {
    console.warn('oshiete: 外観の設定を読めません', fault); // 読めなければ、既定（OS に合わせる）
    return 'system';
  }
}

function writeStored(storage: ThemeStorage | null, theme: Theme): Result<void, ThemeSaveFault> {
  if (!storage) return fail('storage-unavailable');
  try {
    if (theme === 'system') storage.removeItem(THEME_STORAGE_KEY);
    else storage.setItem(THEME_STORAGE_KEY, theme);
    return ok(undefined);
  } catch (fault) {
    console.warn('oshiete: 外観の設定を保存できません', fault);
    return fail('storage-unavailable');
  }
}

export function createThemeController(env: ThemeEnv): ThemeController {
  let current: Theme = readStored(env.storage);
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const reflect = (): void => {
    const attribute = themeAttribute(current);
    if (attribute === null) env.root.removeAttribute(THEME_ATTRIBUTE);
    else env.root.setAttribute(THEME_ATTRIBUTE, attribute);
  };
  const onSystemChange = (): void => {
    if (current === 'system') notify();
  };
  return {
    theme: () => current,
    appearance: () => effectiveAppearance(current, env.system?.matches === true),
    set(theme) {
      current = theme;
      reflect();
      const saved = writeStored(env.storage, theme);
      notify();
      return saved;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      current = readStored(env.storage);
      reflect();
      env.system?.removeEventListener('change', onSystemChange);
      env.system?.addEventListener('change', onSystemChange);
    },
    stop() {
      env.system?.removeEventListener('change', onSystemChange);
    },
  };
}

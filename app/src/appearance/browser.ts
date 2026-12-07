// ブラウザの外観：`localStorage`・`<html>`・`matchMedia` につなぐ（shared/theme の純粋な controller に、ブラウザの部品を渡す）。
// 画面（web）と管理画面（host-admin）が、同じ 1 つを使う（バンドルごとに 1 つ）。shared は、DOM に触らないので、ここに置く。
// DOM は、関数を呼んだときにだけ触る（読み込んだだけでは、何もしない。Worker に入っても無害）。
import { createThemeController, type ThemeController, type ThemeEnv, type ThemeStorage } from '../shared/theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

function browserStorage(): ThemeStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch (fault) {
    console.warn('oshiete: localStorage を使えません', fault); // 使えなければ、保存せずに、その場だけ切り替える
    return null;
  }
}

function browserEnv(): ThemeEnv {
  return {
    storage: browserStorage(),
    root: document.documentElement,
    system: globalThis.matchMedia?.(DARK_QUERY) ?? null,
  };
}

let shared: ThemeController | undefined;

/** このバンドルの外観（初めて呼んだときに作る） */
export function browserTheme(): ThemeController {
  shared ??= createThemeController(browserEnv());
  return shared;
}

/** 保存された外観を `<html>` に反映して、OS の配色の変化を追い始める。入口の先頭で、描く前に呼ぶ */
export function startBrowserTheme(): ThemeController {
  const theme = browserTheme();
  theme.start();
  return theme;
}

/** テスト用：作り直す（環境を、差し替えたあとで） */
export function resetBrowserTheme(): void {
  shared?.stop();
  shared = undefined;
}

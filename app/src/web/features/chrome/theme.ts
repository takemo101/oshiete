// `theme.accent`（定義の色）を、画面のアクセント色にする。明るい色のときは、ボタンの文字を黒にする。
import type { AppStore } from '../../store/state';

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const LUMINANCE_SWITCH = 0.4;

function luminance(hex: string): number | null {
  const m = HEX.exec(hex.trim());
  const digits = m?.[1];
  if (!digits) return null;
  const full = digits.length === 3 ? digits.replace(/./g, (c) => c + c) : digits;
  const [r = 0, g = 0, b = 0] = [0, 2, 4]
    .map((i) => Number.parseInt(full.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyAccent(accent: string | undefined): void {
  if (!accent || !CSS.supports('color', accent)) return;
  const style = document.documentElement.style;
  style.setProperty('--accent', accent);
  const lum = luminance(accent);
  if (lum !== null) style.setProperty('--on-accent', lum > LUMINANCE_SWITCH ? '#111' : '#fff');
}

/** 定義の色を当て、AI が定義を差し替えたときも追う */
export function startTheme(store: AppStore): () => void {
  applyAccent(store.getState().survey.theme.accent);
  return store.subscribe((s, prev) => {
    if (s.survey.theme.accent !== prev.survey.theme.accent) applyAccent(s.survey.theme.accent);
  });
}

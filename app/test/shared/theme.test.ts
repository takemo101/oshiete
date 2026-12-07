import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import {
  createThemeController,
  effectiveAppearance,
  nextTheme,
  parseTheme,
  type SystemScheme,
  THEME_ATTRIBUTE,
  THEME_BOOT_SCRIPT,
  THEME_LABELS,
  THEME_ORDER,
  THEME_STORAGE_KEY,
  THEMES,
  type ThemeStorage,
  themeAttribute,
  themeButtonLabel,
} from '../../src/shared';

/** 偽の保存先・`<html>`・OS の配色 */
function fakeEnv(options: { stored?: string; storage?: 'ok' | 'unavailable' | 'throws'; systemDark?: boolean } = {}) {
  const data = new Map<string, string>();
  if (options.stored !== undefined) data.set(THEME_STORAGE_KEY, options.stored);
  const attributes = new Map<string, string>();
  const listeners = new Set<() => void>();
  const throwing = (): never => {
    throw new DOMException('denied', 'SecurityError');
  };
  const storage: ThemeStorage | null =
    options.storage === 'unavailable'
      ? null
      : {
          getItem: (k) => (options.storage === 'throws' ? throwing() : (data.get(k) ?? null)),
          setItem: (k, v) => (options.storage === 'throws' ? throwing() : void data.set(k, v)),
          removeItem: (k) => (options.storage === 'throws' ? throwing() : void data.delete(k)),
        };
  const system: SystemScheme & { matches: boolean; flip(dark: boolean): void } = {
    matches: options.systemDark === true,
    addEventListener: (_type, l) => void listeners.add(l),
    removeEventListener: (_type, l) => void listeners.delete(l),
    flip(dark) {
      system.matches = dark;
      for (const l of [...listeners]) l();
    },
  };
  const root = {
    setAttribute: (n: string, v: string) => void attributes.set(n, v),
    removeAttribute: (n: string) => void attributes.delete(n),
  };
  return { env: { storage, root, system }, data, attributes, system, listeners };
}

describe('設定の読み取り', () => {
  test('light・dark 以外（不正な値・空・型違い）は、system', () => {
    expect(THEMES).toEqual(['system', 'light', 'dark']);
    expect(['light', 'dark'].map(parseTheme)).toEqual(['light', 'dark']);
    for (const bad of ['system', 'Dark', ' light', '', 'auto', null, undefined, 1, {}, ['dark']]) {
      expect(parseTheme(bad), String(bad)).toBe('system');
    }
  });

  test('3 択のラベルがそろっている', () => {
    expect(Object.keys(THEME_LABELS).sort()).toEqual([...THEMES].sort());
    expect(THEME_LABELS.system).toBe('システム（自動）');
  });

  test('実効の外観：system は OS に従い、light・dark は OS に依らない', () => {
    expect(effectiveAppearance('system', true)).toBe('dark');
    expect(effectiveAppearance('system', false)).toBe('light');
    expect(effectiveAppearance('light', true)).toBe('light');
    expect(effectiveAppearance('dark', false)).toBe('dark');
    expect(themeAttribute('system')).toBeNull();
    expect(themeAttribute('dark')).toBe('dark');
  });
});

describe('巡るボタン', () => {
  test('system → light → dark → system の順に巡る', () => {
    expect(THEME_ORDER).toEqual(['system', 'light', 'dark']);
    expect(['system', 'light', 'dark'].map((t) => nextTheme(parseTheme(t)))).toEqual(['light', 'dark', 'system']);
  });

  test('説明文：system のときだけ「いまは…」を足す。押すと次の設定になると言う', () => {
    expect(themeButtonLabel('system', 'light')).toBe('外観：システム（自動）。いまはライト。押すと、ライトにします');
    expect(themeButtonLabel('system', 'dark')).toBe('外観：システム（自動）。いまはダーク。押すと、ライトにします');
    expect(themeButtonLabel('light', 'light')).toBe('外観：ライト。押すと、ダークにします');
    expect(themeButtonLabel('dark', 'dark')).toBe('外観：ダーク。押すと、システム（自動）にします');
  });
});

describe('外観の操作と保存', () => {
  test('起動：保存された値を、<html> に反映する。system（キーなし・不正値）は、属性なし', () => {
    const saved = fakeEnv({ stored: 'dark' });
    createThemeController(saved.env).start();
    expect(saved.attributes.get(THEME_ATTRIBUTE)).toBe('dark');
    for (const stored of [undefined, 'neon']) {
      const fresh = fakeEnv(stored === undefined ? {} : { stored });
      createThemeController(fresh.env).start();
      expect(fresh.attributes.has(THEME_ATTRIBUTE)).toBe(false);
    }
  });

  test('set：属性と保存が変わる。system は、属性を外し、キーを消す', () => {
    const f = fakeEnv();
    const theme = createThemeController(f.env);
    expect(theme.set('dark').ok).toBe(true);
    expect([f.attributes.get(THEME_ATTRIBUTE), f.data.get(THEME_STORAGE_KEY)]).toEqual(['dark', 'dark']);
    theme.set('light');
    expect([f.attributes.get(THEME_ATTRIBUTE), f.data.get(THEME_STORAGE_KEY)]).toEqual(['light', 'light']);
    theme.set('system');
    expect(f.attributes.has(THEME_ATTRIBUTE)).toBe(false);
    expect(f.data.has(THEME_STORAGE_KEY)).toBe(false);
    expect(theme.theme()).toBe('system');
  });

  test('保存できない環境（storage なし・SecurityError）でも、その場の切り替えは効く。失敗は Result で返る', () => {
    for (const storage of ['unavailable', 'throws'] as const) {
      const f = fakeEnv({ storage });
      const theme = createThemeController(f.env);
      theme.start();
      const result = theme.set('dark');
      expect(result).toEqual({ ok: false, errors: ['storage-unavailable'] });
      expect(f.attributes.get(THEME_ATTRIBUTE)).toBe('dark');
      expect(theme.theme()).toBe('dark');
      expect(theme.appearance()).toBe('dark');
    }
  });

  test('外観の通知は 1 つ：設定の変更と、system のときの OS の変化で届く。light・dark のときは、OS が変わっても届かない', () => {
    const f = fakeEnv({ systemDark: false });
    const theme = createThemeController(f.env);
    theme.start();
    const seen: string[] = [];
    const off = theme.subscribe(() => seen.push(`${theme.theme()}/${theme.appearance()}`));
    f.system.flip(true);
    theme.set('light');
    f.system.flip(false);
    theme.set('system');
    f.system.flip(true);
    expect(seen).toEqual(['system/dark', 'light/light', 'system/light', 'system/dark']);
    off();
    theme.set('dark');
    expect(seen).toHaveLength(4);
    theme.stop();
    expect(f.listeners.size).toBe(0);
  });
});

describe('/theme.js（描く前の反映）', () => {
  const run = (stored: unknown) => {
    const attrs = new Map<string, string>();
    const sandbox = {
      document: {
        documentElement: {
          setAttribute: (n: string, v: string) => void attrs.set(n, v),
          removeAttribute: (n: string) => void attrs.delete(n),
        },
      },
      localStorage: {
        getItem: (k: string) => {
          if (k !== THEME_STORAGE_KEY) throw new Error(`知らないキー: ${k}`);
          if (stored instanceof Error) throw stored;
          return stored;
        },
      },
    };
    vm.runInNewContext(THEME_BOOT_SCRIPT, sandbox);
    return attrs.get(THEME_ATTRIBUTE) ?? null;
  };

  test('parseTheme と同じ判断（light・dark だけ反映。それ以外・読めないときは、属性なし）', () => {
    for (const stored of ['light', 'dark', 'system', 'x', '', null, new Error('SecurityError')]) {
      const expected = themeAttribute(parseTheme(stored instanceof Error ? null : stored));
      expect(run(stored), String(stored)).toBe(expected);
    }
  });

  test('外へ通信せず、インラインに頼らない自己完結の短い文', () => {
    expect(THEME_BOOT_SCRIPT).not.toMatch(/fetch|XMLHttpRequest|eval|import/);
    expect(THEME_BOOT_SCRIPT.length).toBeLessThan(400);
  });
});

// @vitest-environment jsdom
// 外観（ライト・ダーク・自動）：アンケート画面の「⋯」メニューの 3 択と、図（mermaid）の描き直し。
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserTheme, resetBrowserTheme } from '../../src/appearance/browser';
import { THEME_STORAGE_KEY } from '../../src/shared';
import { Md } from '../../src/web/markdown/Md';
import { createHarness, installBrowserFakes, renderApp, SAMPLE, surveyOf } from './support';

const html = document.documentElement;

/** OS の配色（暗いか）を、テストから変えられる `matchMedia` */
function stubSystemScheme(initialDark: boolean): { flip(dark: boolean): void } {
  let dark = initialDark;
  const listeners = new Set<() => void>();
  const base = window.matchMedia;
  window.matchMedia = ((query: string) =>
    query.includes('prefers-color-scheme')
      ? {
          get matches() {
            return dark;
          },
          media: query,
          addEventListener: (_t: string, l: () => void) => void listeners.add(l),
          removeEventListener: (_t: string, l: () => void) => void listeners.delete(l),
        }
      : base(query)) as typeof window.matchMedia;
  return {
    flip(next) {
      dark = next;
      for (const l of [...listeners]) l();
    },
  };
}

beforeEach(() => {
  installBrowserFakes();
  localStorage.clear();
  html.removeAttribute('data-theme');
  resetBrowserTheme();
});
afterEach(() => {
  resetBrowserTheme();
  vi.restoreAllMocks();
});

function renderHeader(options: { systemDark?: boolean } = {}) {
  const os = stubSystemScheme(options.systemDark === true);
  resetBrowserTheme(); // OS の配色の偽物を、つなぎ直す
  browserTheme().start(); // 保存された選びを反映し、OS の変化を追う（入口の `startBrowserTheme`）
  renderApp(createHarness(surveyOf(SAMPLE)).store);
  return { user: userEvent.setup(), os };
}
const themeButton = () => screen.getByRole('button', { name: /^外観：/ });

describe('ヘッダーの外観ボタン', () => {
  it('メニューの中ではなく、ヘッダーにある。既定は「システム（自動）」で、絵はモニター', () => {
    renderHeader();
    const button = themeButton();
    expect(within(screen.getByRole('banner')).getByRole('button', { name: /^外観：/ })).toBe(button);
    expect(button).toHaveAttribute('data-theme-mode', 'system');
    expect(button.querySelector('svg')).not.toBeNull();
    expect(screen.queryByRole('menuitemradio', { hidden: true })).toBeNull();
  });

  it('押すたびに、system → light → dark → system と巡り、data-theme・保存・title・aria-label・data-theme-mode が変わる', async () => {
    const { user } = renderHeader();
    const steps = [
      { mode: 'light', attr: 'light', stored: 'light', label: '外観：ライト。押すと、ダークにします' },
      { mode: 'dark', attr: 'dark', stored: 'dark', label: '外観：ダーク。押すと、システム（自動）にします' },
      {
        mode: 'system',
        attr: null,
        stored: null,
        label: '外観：システム（自動）。いまはライト。押すと、ライトにします',
      },
    ] as const;
    expect(themeButton()).toHaveAttribute('aria-label', steps[2].label);
    const icons = new Set<string>([themeButton().innerHTML]);
    for (const step of steps) {
      await user.click(themeButton());
      expect(html.getAttribute('data-theme')).toBe(step.attr);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(step.stored);
      expect(themeButton()).toHaveAttribute('data-theme-mode', step.mode);
      expect(themeButton()).toHaveAttribute('aria-label', step.label);
      expect(themeButton()).toHaveAttribute('title', step.label);
      icons.add(themeButton().innerHTML);
    }
    expect(icons.size).toBe(3); // モニター・太陽・月
  });

  it('OS がダークで system のとき、「いまはダーク」と言う。OS が変わると、言い直す', async () => {
    const { os } = renderHeader({ systemDark: true });
    expect(themeButton()).toHaveAttribute('aria-label', '外観：システム（自動）。いまはダーク。押すと、ライトにします');
    act(() => os.flip(false));
    await waitFor(() => expect(themeButton()).toHaveAttribute('aria-label', expect.stringContaining('いまはライト')));
  });

  it('保存済みの選びで起動する（再読み込みで保つ）', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    resetBrowserTheme();
    renderHeader();
    expect(themeButton()).toHaveAttribute('data-theme-mode', 'dark');
  });

  it('保存できない環境でも、その場で切り替わり、保存できないことを知らせる', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const { user } = renderHeader();
    await user.click(themeButton());
    expect(html.getAttribute('data-theme')).toBe('light');
    expect(await screen.findByText(/外観を保存できません/)).toBeInTheDocument();
  });

  it('「⋯」メニューには、外観の項目がない（二重にしない）', async () => {
    const { user } = renderHeader();
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    expect(screen.queryByText('ダーク')).toBeNull();
    expect(screen.queryByText('外観')).toBeNull();
  });
});

describe('図（mermaid）は、外観を切り替えた直後に、新しい外観で描き直される', () => {
  const SRC = '```mermaid\nflowchart LR\n  A-->B\n```';
  const fakeMermaid = () => {
    const themes: string[] = [];
    const render_ = vi.fn(async () => ({ svg: `<svg data-theme="${themes.at(-1)}"></svg>` }));
    Reflect.set(globalThis, 'mermaid', { initialize: (c: { theme: string }) => themes.push(c.theme), render: render_ });
    return { themes, render_ };
  };
  afterEach(() => Reflect.deleteProperty(globalThis, 'mermaid'));

  it('設定の切り替え：default → dark → default', async () => {
    stubSystemScheme(false);
    const { themes, render_ } = fakeMermaid();
    const { container } = render(<Md src={SRC} />);
    await waitFor(() => expect(container.querySelector('svg[data-theme="default"]')).not.toBeNull());
    act(() => void browserTheme().set('dark'));
    await waitFor(() => expect(container.querySelector('svg[data-theme="dark"]')).not.toBeNull());
    act(() => void browserTheme().set('light'));
    await waitFor(() => expect(container.querySelector('svg[data-theme="default"]')).not.toBeNull());
    expect(themes).toEqual(['default', 'dark', 'default']);
    expect(render_).toHaveBeenCalledTimes(3);
  });

  it('「自動」のときは、OS の配色が変わると追う。ライトを選んでいれば、OS が変わっても描き直さない', async () => {
    const os = stubSystemScheme(false);
    const { themes, render_ } = fakeMermaid();
    browserTheme().start();
    const { container } = render(<Md src={SRC} />);
    await waitFor(() => expect(container.querySelector('svg[data-theme="default"]')).not.toBeNull());
    act(() => os.flip(true));
    await waitFor(() => expect(container.querySelector('svg[data-theme="dark"]')).not.toBeNull());
    act(() => void browserTheme().set('dark'));
    await waitFor(() => expect(render_).toHaveBeenCalledTimes(2)); // 実効の外観は、dark のまま：描き直さない
    act(() => void browserTheme().set('light'));
    await waitFor(() => expect(container.querySelector('svg[data-theme="default"]')).not.toBeNull());
    act(() => os.flip(false));
    act(() => os.flip(true));
    expect(themes).toEqual(['default', 'dark', 'default']);
  });
});

// @vitest-environment jsdom
// 外観（ライト・ダーク・自動）：アンケート画面の「⋯」メニューの 3 択と、図（mermaid）の描き直し。
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserTheme, resetBrowserTheme, THEME_STORAGE_KEY } from '../../src/shared';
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

async function openMenu() {
  const user = userEvent.setup();
  renderApp(createHarness(surveyOf(SAMPLE)).store);
  await user.click(screen.getByRole('button', { name: 'メニュー' }));
  return { user, group: screen.getByRole('group', { name: '外観' }) };
}
const radio = (group: HTMLElement, name: string) => within(group).getByRole('menuitemradio', { name });

describe('メニューの「外観」', () => {
  it('3 択（自動・ライト・ダーク）が並び、既定は「自動」が選ばれている', async () => {
    const { group } = await openMenu();
    expect(
      within(group)
        .getAllByRole('menuitemradio')
        .map((r) => r.textContent?.replace('✓', '')),
    ).toEqual(['自動（OS に合わせる）', 'ライト', 'ダーク']);
    expect(radio(group, '自動（OS に合わせる）')).toHaveAttribute('aria-checked', 'true');
    expect(radio(group, 'ライト')).toHaveAttribute('aria-checked', 'false');
    expect(radio(group, 'ダーク')).toHaveAttribute('aria-checked', 'false');
  });

  it('「ダーク」「ライト」で、data-theme と保存が変わる。選びは、開き直しても映る', async () => {
    const { user, group } = await openMenu();
    await user.click(radio(group, 'ダーク'));
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(screen.getByRole('menu', { hidden: true })).not.toBeVisible();

    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    expect(radio(screen.getByRole('group', { name: '外観' }), 'ダーク')).toHaveAttribute('aria-checked', 'true');
    await user.click(radio(screen.getByRole('group', { name: '外観' }), 'ライト'));
    expect(html.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('「自動」で、属性が外れ、保存のキーが消える', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    html.setAttribute('data-theme', 'dark');
    resetBrowserTheme();
    const { user, group } = await openMenu();
    expect(radio(group, 'ダーク')).toHaveAttribute('aria-checked', 'true');
    await user.click(radio(group, '自動（OS に合わせる）'));
    expect(html.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('保存できない環境でも、その場で切り替わり、保存できないことを知らせる', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const { user, group } = await openMenu();
    await user.click(radio(group, 'ダーク'));
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(await screen.findByText(/外観を保存できません/)).toBeInTheDocument();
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

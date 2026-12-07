// @vitest-environment jsdom
// 管理画面の「外観」ボタン：ヘッダーに小さなボタン → 自動・ライト・ダークの 3 択のメニュー。
import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resetBrowserTheme, THEME_STORAGE_KEY } from '../../src/shared';
import { survey } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

const html = document.documentElement;
const list = route('GET', '/api/admin/surveys', json([survey()]));

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute('data-theme');
  resetBrowserTheme();
});
afterEach(() => {
  document.body.replaceChildren();
  resetBrowserTheme();
  vi.restoreAllMocks();
});

async function mountHeader() {
  const { fetch } = fakeFetch(list);
  const mounted = await mount(fetch);
  const header = mounted.root.querySelector<HTMLElement>('header');
  if (header === null) throw new Error('ヘッダーがありません');
  return { ...mounted, header, user: userEvent.setup() };
}
const trigger = (header: HTMLElement) => within(header).getByRole('button', { name: /^外観/ });

describe('管理画面の外観', () => {
  test('ヘッダーに、外観のボタン（aria-label・title・絵）がある。既定は「自動」', async () => {
    const { header } = await mountHeader();
    const button = trigger(header);
    expect(button).toHaveAttribute('aria-label', '外観（自動（OS に合わせる））');
    expect(button).toHaveAttribute('title', '外観');
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button.querySelector('svg')).not.toBeNull();
  });

  test('3 択のメニュー。選ぶと data-theme と保存が変わり、ボタンの絵・名前が変わる', async () => {
    const { header, user } = await mountHeader();
    const before = trigger(header).innerHTML;
    await user.click(trigger(header));
    const radios = within(header).getAllByRole('menuitemradio');
    expect(radios.map((r) => r.textContent)).toEqual(['自動（OS に合わせる）', 'ライト', 'ダーク']);
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);

    await user.click(within(header).getByRole('menuitemradio', { name: 'ダーク' }));
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(trigger(header)).toHaveAttribute('aria-label', '外観（ダーク）');
    expect(trigger(header).innerHTML).not.toBe(before);

    await user.click(trigger(header));
    expect(
      within(header)
        .getAllByRole('menuitemradio')
        .map((r) => r.getAttribute('aria-checked')),
    ).toEqual(['false', 'false', 'true']);
    await user.click(within(header).getByRole('menuitemradio', { name: 'ライト' }));
    expect(html.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  test('「自動」で、属性が外れ、キーが消える', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    html.setAttribute('data-theme', 'light');
    resetBrowserTheme();
    const { header, user } = await mountHeader();
    await user.click(trigger(header));
    expect(within(header).getByRole('menuitemradio', { name: 'ライト' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(header).getByRole('menuitemradio', { name: '自動（OS に合わせる）' }));
    expect(html.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  test('保存できなくても切り替わり、知らせが出る', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const { header, root, user } = await mountHeader();
    await user.click(trigger(header));
    await user.click(within(header).getByRole('menuitemradio', { name: 'ダーク' }));
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(within(root).getByText(/外観を保存できません/)).toBeInTheDocument();
  });

  test('Esc で閉じて、ボタンに戻る。矢印キーで項目を動ける', async () => {
    const { header, user } = await mountHeader();
    trigger(header).focus();
    await user.keyboard('{ArrowDown}');
    expect(within(header).getByRole('menuitemradio', { name: '自動（OS に合わせる）' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(within(header).getByRole('menuitemradio', { name: 'ライト' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(trigger(header)).toHaveFocus();
    expect(trigger(header)).toHaveAttribute('aria-expanded', 'false');
  });
});

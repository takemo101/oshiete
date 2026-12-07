// @vitest-environment jsdom
// 管理画面の「外観」ボタン：ヘッダーに小さなボタン → 自動・ライト・ダークの 3 択のメニュー。
import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resetBrowserTheme } from '../../src/appearance/browser';
import { THEME_STORAGE_KEY } from '../../src/shared';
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
const button = (header: HTMLElement) => within(header).getByRole('button', { name: /^外観：/ });

describe('管理画面の外観ボタン', () => {
  test('ヘッダーに、絵 1 つのボタンがある（メニューは開かない）。既定は「システム（自動）」', async () => {
    const { header } = await mountHeader();
    const b = button(header);
    expect(b).toHaveAttribute('data-theme-mode', 'system');
    expect(b).toHaveAttribute('aria-label', '外観：システム（自動）。いまはライト。押すと、ライトにします');
    expect(b).toHaveAttribute('title', b.getAttribute('aria-label'));
    expect(b).not.toHaveAttribute('aria-haspopup');
    expect(b.querySelector('svg')).not.toBeNull();
    expect(within(header).queryByRole('menuitemradio')).toBeNull();
  });

  test('押すたびに、system → light → dark → system と巡り、data-theme・保存・説明・絵が変わる', async () => {
    const { header, user } = await mountHeader();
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
    const icons = new Set<string>([button(header).innerHTML]);
    for (const step of steps) {
      await user.click(button(header));
      expect(html.getAttribute('data-theme')).toBe(step.attr);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(step.stored);
      expect(button(header)).toHaveAttribute('data-theme-mode', step.mode);
      expect(button(header)).toHaveAttribute('aria-label', step.label);
      expect(button(header)).toHaveAttribute('title', step.label);
      icons.add(button(header).innerHTML);
    }
    expect(icons.size).toBe(3);
  });

  test('保存された選びで始まる', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    resetBrowserTheme();
    const { header } = await mountHeader();
    expect(button(header)).toHaveAttribute('data-theme-mode', 'dark');
  });

  test('保存できなくても切り替わり、知らせが出る', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const { header, root, user } = await mountHeader();
    await user.click(button(header));
    expect(html.getAttribute('data-theme')).toBe('light');
    expect(within(root).getByText(/外観を保存できません/)).toBeInTheDocument();
  });
});

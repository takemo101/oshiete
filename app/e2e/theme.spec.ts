// 外観（自動・ライト・ダーク）を、実際の Chrome で確かめる：アンケート（file://）と管理画面（host dev）。
// OS の配色は `colorScheme` のエミュレーションで変える。背景色は、実際に描かれた色（canvas で RGB にして）の明るさで見る。
import fs from 'node:fs';
import path from 'node:path';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { buildAdmin } from '../scripts/build-host';
import { startHostDev } from '../src/server/host-dev';
import { buildApp, writePage } from './support/app-page';

const OUT = '/tmp/oshiete-web-e2e-theme';
const ADMIN_DIR = path.join(OUT, 'admin-public');
const MERMAID_SRC = path.join(import.meta.dirname, '..', 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');

const SURVEY = {
  id: 'theme-check',
  title: '外観の確認',
  layout: 'all',
  sections: [
    {
      questions: [
        {
          id: 'q1',
          type: 'single',
          title: 'どれですか？',
          description: '```mermaid\nflowchart LR\n  A[はじめ] --> B[おわり]\n```',
          options: ['はい', 'いいえ'],
        },
      ],
    },
  ],
};

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
  fs.copyFileSync(MERMAID_SRC, path.join(OUT, 'mermaid.min.js'));
});

/** いま描かれている背景の明るさ（0〜255）。CSS の色（oklch など）を、canvas で RGB にして測る */
async function brightness(page: Page, selector = 'body'): Promise<number> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`${sel} がありません`);
    // 背景が透明なら、親をたどる
    let node: Element | null = el;
    let color = 'rgba(0, 0, 0, 0)';
    while (node) {
      color = getComputedStyle(node).backgroundColor;
      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(color)) break;
      node = node.parentElement;
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('canvas を使えません');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }, selector);
}
type Mode = 'system' | 'light' | 'dark';
const themeButton = (page: Page) => page.getByRole('button', { name: /^外観：/ });
/** 外観ボタンを、目的の設定になるまで押す（system → light → dark → system と巡る）。押した回数を返す */
async function cycleTo(page: Page, mode: Mode): Promise<number> {
  let presses = 0;
  while ((await themeButton(page).getAttribute('data-theme-mode')) !== mode) {
    await themeButton(page).click();
    if (++presses > 3) throw new Error(`${mode} に巡りません`);
  }
  return presses;
}
/** 外観ボタンが、画面の幅に収まり、44px 以上で、ほかのヘッダーの部品と重ならない */
async function expectFitsHeader(page: Page): Promise<void> {
  const width = page.viewportSize()?.width ?? 0;
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true,
  );
  const box = await themeButton(page).boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  const overlaps = await page.evaluate(
    (r) => {
      const hit = (b: Element) => {
        const o = b.getBoundingClientRect();
        return o.left < r.right - 1 && o.right > r.left + 1 && o.top < r.bottom - 1 && o.bottom > r.top + 1;
      };
      const button = document.querySelector('[data-theme-mode]');
      return [...document.querySelectorAll('header button, header a')].filter((b) => b !== button && hit(b)).length;
    },
    { left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height },
  );
  expect(overlaps).toBe(0);
}
const DARK_MAX = 90;
const LIGHT_MIN = 200;
const isDark = async (page: Page, selector?: string) => expect(await brightness(page, selector)).toBeLessThan(DARK_MAX);
const isLight = async (page: Page, selector?: string) =>
  expect(await brightness(page, selector)).toBeGreaterThan(LIGHT_MIN);
const dataTheme = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('oshiete-theme'));

test.describe('アンケート（オフライン・file://）', () => {
  let url: string;
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(() => {
    url = writePage(OUT, 'survey', SURVEY);
  });
  test.afterEach(async () => {
    await context?.close();
  });

  const open = async (browser: Parameters<Parameters<typeof test>[2]>[0]['browser'], colorScheme: 'light' | 'dark') => {
    context = await browser.newContext({ colorScheme });
    page = await context.newPage();
    await page.goto(url);
    await themeButton(page).waitFor();
  };
  const choose = (mode: Mode) => cycleTo(page, mode);

  test('OS=ライト：「ダーク」を選ぶと暗くなり、再読み込みしても保つ。「自動」に戻すと OS に従う', async ({
    browser,
  }) => {
    await open(browser, 'light');
    await isLight(page);
    expect(await dataTheme(page)).toBeNull();
    await expect(themeButton(page)).toHaveAttribute('data-theme-mode', 'system');
    await expect(themeButton(page)).toHaveAttribute(
      'aria-label',
      '外観：システム（自動）。いまはライト。押すと、ライトにします',
    );

    await choose('dark');
    await isDark(page);
    expect(await dataTheme(page)).toBe('dark');
    expect(await stored(page)).toBe('dark');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');

    await page.reload();
    await themeButton(page).waitFor();
    await isDark(page);
    expect(await dataTheme(page)).toBe('dark');
    await expect(themeButton(page)).toHaveAttribute('data-theme-mode', 'dark');
    await expect(themeButton(page)).toHaveAttribute('aria-label', '外観：ダーク。押すと、システム（自動）にします');

    await choose('system');
    await isLight(page);
    expect(await dataTheme(page)).toBeNull();
    expect(await stored(page)).toBeNull();
    await page.emulateMedia({ colorScheme: 'dark' }); // 自動：OS が暗くなれば、追う
    await isDark(page);
  });

  test('巡る順：system → light → dark → system。OS=ダークの system は「いまはダーク」と言う', async ({ browser }) => {
    await open(browser, 'dark');
    await expect(themeButton(page)).toHaveAttribute(
      'aria-label',
      '外観：システム（自動）。いまはダーク。押すと、ライトにします',
    );
    const seen: (string | null)[] = [];
    for (let i = 0; i < 3; i++) {
      await themeButton(page).click();
      seen.push(await themeButton(page).getAttribute('data-theme-mode'));
    }
    expect(seen).toEqual(['light', 'dark', 'system']);
    expect(await dataTheme(page)).toBeNull();
  });

  test('ヘッダーが、スマホ幅（390px）でも、はみ出さず、押す場所は 44px 以上', async ({ browser }) => {
    await open(browser, 'light');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole('button', { name: 'はじめる' }).click();
    await expectFitsHeader(page);
  });

  test('OS=ダーク：「ライト」を選ぶと明るくなる。OS が変わっても、選びを保つ', async ({ browser }) => {
    await open(browser, 'dark');
    await isDark(page);
    await choose('light');
    await isLight(page);
    expect(await dataTheme(page)).toBe('light');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
    await page.reload();
    await themeButton(page).waitFor();
    await isLight(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await isLight(page);
  });

  test('Mermaid の図：切り替えた直後に、新しい外観で描き直される（OS が変わったときも、自動なら追う）', async ({
    browser,
  }) => {
    await open(browser, 'light');
    await page.getByRole('button', { name: 'はじめる' }).click();
    const svg = page.locator('.md-mermaid[data-state="done"] .md-mermaid-svg svg');
    await expect(svg).toBeVisible();
    const lightMarkup = await svg.evaluate((el) => el.outerHTML);
    // mermaid の dark テーマは、ノードの地・文字の色が違う（スタイルに入る）
    const themeOf = (markup: string) => (/#1f2020|lightgrey|#ccc/i.test(markup) ? 'dark' : 'light');
    expect(themeOf(lightMarkup)).toBe('light');

    await choose('dark');
    await expect.poll(async () => themeOf(await svg.evaluate((el) => el.outerHTML))).toBe('dark');
    await choose('light');
    await expect.poll(async () => themeOf(await svg.evaluate((el) => el.outerHTML))).toBe('light');
    await choose('system');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => themeOf(await svg.evaluate((el) => el.outerHTML))).toBe('dark');
  });
});

test.describe('管理画面（host dev）', () => {
  let host: Awaited<ReturnType<typeof startHostDev>>;
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async () => {
    fs.mkdirSync(ADMIN_DIR, { recursive: true });
    await buildAdmin(ADMIN_DIR);
    fs.writeFileSync(path.join(ADMIN_DIR, 'app.html'), '<!doctype html><title>app</title>');
    host = await startHostDev({
      port: 0,
      dir: path.join(OUT, 'host-data'),
      admins: 'admin:secret',
      publicDir: ADMIN_DIR,
    });
  });
  test.afterAll(async () => {
    await host.close();
  });
  test.afterEach(async () => {
    await context?.close();
  });

  const open = async (browser: Parameters<Parameters<typeof test>[2]>[0]['browser'], colorScheme: 'light' | 'dark') => {
    context = await browser.newContext({ colorScheme, httpCredentials: { username: 'admin', password: 'secret' } });
    page = await context.newPage();
    await page.goto(`${host.url}/admin`);
    await themeButton(page).waitFor();
  };
  const choose = (mode: Mode) => cycleTo(page, mode);

  test('OS=ライト：「ダーク」で暗く・再読み込みでも保つ／「自動」に戻すと OS に従う', async ({ browser }) => {
    await open(browser, 'light');
    await isLight(page);
    await choose('dark');
    await isDark(page);
    expect(await stored(page)).toBe('dark');
    await expect(themeButton(page)).toHaveAttribute('aria-label', '外観：ダーク。押すと、システム（自動）にします');
    await page.reload();
    await themeButton(page).waitFor();
    await isDark(page);
    // 同じオリジンの、簡素なページ（見つかりません）も、選んだ外観（/theme.js）で出る
    await page.goto(`${host.url}/nope`);
    await expect(page.getByRole('heading', { name: '見つかりません' })).toBeVisible();
    await isDark(page);
    await page.goto(`${host.url}/admin`);
    await choose('system');
    await isLight(page);
    expect(await stored(page)).toBeNull();
    await page.goto(`${host.url}/nope`);
    await isLight(page);
  });

  test('OS=ダーク：「ライト」で明るくなる。簡素なページも、ライトで出る', async ({ browser }) => {
    await open(browser, 'dark');
    await isDark(page);
    await choose('light');
    await isLight(page);
    await page.reload();
    await themeButton(page).waitFor();
    await isLight(page);
    await page.goto(`${host.url}/nope`);
    await isLight(page);
  });

  test('ヘッダーが、狭い画面（スマホ幅）でも、はみ出さず、押す場所は 44px 以上', async ({ browser }) => {
    await open(browser, 'light');
    await page.setViewportSize({ width: 375, height: 700 });
    await expectFitsHeader(page);
  });

  test('ヘッダーは、スマホ幅（360〜480px）で、1 行に収まる（名前の文字は、見た目だけ隠し、読み上げには残す）', async ({
    browser,
  }) => {
    await open(browser, 'light');
    for (const width of [360, 390, 480]) {
      await page.setViewportSize({ width, height: 700 });
      // 名前（whoami）が返ってから測る
      await expect(page.locator('.who-name')).toHaveText('admin');
      const header = await page.locator('header.hd').boundingBox();
      expect(header?.height ?? 999).toBeLessThanOrEqual(60); // 1 行（52px ＋ 境界線）
      const tops = await page.evaluate(() =>
        [...document.querySelectorAll('header .brand, header .nav a.btn, header .theme-btn')].map((e) =>
          Math.round(e.getBoundingClientRect().top),
        ),
      );
      expect(tops.length).toBe(3);
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(8);
      const who = await page.locator('.who').boundingBox();
      expect((who?.width ?? 0) <= 2).toBe(true); // 見た目は隠れている
      await expectFitsHeader(page);
    }
    // 広い画面では、名前が見える
    await page.setViewportSize({ width: 1024, height: 700 });
    await expect(page.locator('.who-name')).toBeVisible();
  });
});

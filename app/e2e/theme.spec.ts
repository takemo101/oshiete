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
    await page.getByRole('button', { name: 'メニュー' }).waitFor();
  };
  const choose = async (name: string) => {
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('menuitemradio', { name }).click();
  };

  test('OS=ライト：「ダーク」を選ぶと暗くなり、再読み込みしても保つ。「自動」に戻すと OS に従う', async ({
    browser,
  }) => {
    await open(browser, 'light');
    await isLight(page);
    expect(await dataTheme(page)).toBeNull();
    await page.getByRole('button', { name: 'メニュー' }).click();
    await expect(page.getByRole('menuitemradio', { name: '自動（OS に合わせる）' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.press('Escape');

    await choose('ダーク');
    await isDark(page);
    expect(await dataTheme(page)).toBe('dark');
    expect(await stored(page)).toBe('dark');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');

    await page.reload();
    await page.getByRole('button', { name: 'メニュー' }).waitFor();
    await isDark(page);
    expect(await dataTheme(page)).toBe('dark');
    await page.getByRole('button', { name: 'メニュー' }).click();
    await expect(page.getByRole('menuitemradio', { name: 'ダーク' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');

    await choose('自動（OS に合わせる）');
    await isLight(page);
    expect(await dataTheme(page)).toBeNull();
    expect(await stored(page)).toBeNull();
    await page.emulateMedia({ colorScheme: 'dark' }); // 自動：OS が暗くなれば、追う
    await isDark(page);
  });

  test('OS=ダーク：「ライト」を選ぶと明るくなる。OS が変わっても、選びを保つ', async ({ browser }) => {
    await open(browser, 'dark');
    await isDark(page);
    await choose('ライト');
    await isLight(page);
    expect(await dataTheme(page)).toBe('light');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
    await page.reload();
    await page.getByRole('button', { name: 'メニュー' }).waitFor();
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

    await choose('ダーク');
    await expect.poll(async () => themeOf(await svg.evaluate((el) => el.outerHTML))).toBe('dark');
    await choose('ライト');
    await expect.poll(async () => themeOf(await svg.evaluate((el) => el.outerHTML))).toBe('light');
    await choose('自動（OS に合わせる）');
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
    await page.getByRole('button', { name: /^外観/ }).waitFor();
  };
  const choose = async (name: string) => {
    await page.getByRole('button', { name: /^外観/ }).click();
    await page.getByRole('menuitemradio', { name }).click();
  };

  test('OS=ライト：「ダーク」で暗く・再読み込みでも保つ／「自動」に戻すと OS に従う', async ({ browser }) => {
    await open(browser, 'light');
    await isLight(page);
    await choose('ダーク');
    await isDark(page);
    expect(await stored(page)).toBe('dark');
    await expect(page.getByRole('button', { name: /^外観/ })).toHaveAttribute('aria-label', '外観（ダーク）');
    await page.reload();
    await page.getByRole('button', { name: /^外観/ }).waitFor();
    await isDark(page);
    // 同じオリジンの、簡素なページ（見つかりません）も、選んだ外観（/theme.js）で出る
    await page.goto(`${host.url}/nope`);
    await expect(page.getByRole('heading', { name: '見つかりません' })).toBeVisible();
    await isDark(page);
    await page.goto(`${host.url}/admin`);
    await choose('自動（OS に合わせる）');
    await isLight(page);
    expect(await stored(page)).toBeNull();
    await page.goto(`${host.url}/nope`);
    await isLight(page);
  });

  test('OS=ダーク：「ライト」で明るくなる。簡素なページも、ライトで出る', async ({ browser }) => {
    await open(browser, 'dark');
    await isDark(page);
    await choose('ライト');
    await isLight(page);
    await page.reload();
    await page.getByRole('button', { name: /^外観/ }).waitFor();
    await isLight(page);
    await page.goto(`${host.url}/nope`);
    await isLight(page);
  });

  test('ヘッダーが、狭い画面（スマホ幅）でも、はみ出さない', async ({ browser }) => {
    await open(browser, 'light');
    await page.setViewportSize({ width: 375, height: 700 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
    await page.getByRole('button', { name: /^外観/ }).click();
    const box = await page.getByRole('menu', { name: '外観' }).boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
  });
});

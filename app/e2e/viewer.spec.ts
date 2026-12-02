// 本文の画像・図（Q1：表・図・画像）と、拡大表示を、実際の Chrome（file://）で確かめる。
// 図・画像が列の真ん中に出る → 「拡大表示」で開く → 初期表示は窓の真ん中 → ホイール・ドラッグ・ダブルクリック・Esc → コンソールエラー 0
import fs from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { buildApp, EXAMPLES, readExample, writePage } from './support/app-page';

const OUT = '/tmp/oshiete-web-e2e-viewer';
const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

/** full-check の Q1。相対パスの画像（CLI が埋め込む）は、data: に置き換える。`wide`：列より広い画像（2400×1200） */
function q1Survey(wide = false): Record<string, unknown> {
  const screenA = fs.readFileSync(`${EXAMPLES}/img/screen-a.svg`, 'utf8');
  const big =
    '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1200"><rect width="2400" height="1200" fill="#9cf"/></svg>';
  const text = JSON.stringify(readExample('full-check.survey.json')).replaceAll(
    'img/screen-a.svg',
    svgUri(wide ? big : screenA),
  );
  return JSON.parse(text);
}

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

async function openQ1(page: Page, name: string, wide = false): Promise<void> {
  await page.goto(writePage(OUT, name, q1Survey(wide)));
  await page.getByRole('button', { name: 'はじめる' }).click();
  await expect(page.locator('.md-mermaid-svg svg')).toBeVisible();
  await expect(page.locator('.md-img')).toBeVisible();
  await page.locator('.md-fig').scrollIntoViewIfNeeded();
}

const box = async (el: Locator) => {
  const b = await el.boundingBox();
  if (!b) throw new Error('要素が見えません');
  return b;
};
const centerX = (b: { x: number; width: number }): number => b.x + b.width / 2;
/** 質問の説明（Markdown）の列 */
const column = (page: Page): Locator => page.locator('.md', { has: page.locator('.md-fig') }).first();

test.describe('本文の画像・図', () => {
  test('画像・mermaid の図は、列の真ん中に出る（右上に、いつも見える「拡大表示」ボタン）', async ({ page }) => {
    const errors = watchErrors(page);
    await openQ1(page, 'center');
    const col = await box(column(page));
    expect(Math.abs(centerX(await box(page.locator('.md-img'))) - centerX(col))).toBeLessThanOrEqual(2);
    expect(Math.abs(centerX(await box(page.locator('.md-mermaid-svg svg'))) - centerX(col))).toBeLessThanOrEqual(2);
    // 表は、これまでどおり、列いっぱい
    expect((await box(page.locator('.md-table-wrap'))).width).toBeCloseTo(col.width, 0);
    // ボタンは、図・画像の右上
    for (const [button, target] of [
      [page.getByRole('button', { name: /拡大表示：画面 A/ }), page.locator('.md-fig')],
      [page.getByRole('button', { name: '拡大表示：図' }), page.locator('.md-mermaid')],
    ] as const) {
      await expect(button).toBeVisible();
      await expect(button).toContainText('拡大表示');
      const b = await box(button);
      const t = await box(target);
      expect(b.x + b.width).toBeLessThanOrEqual(t.x + t.width);
      expect(b.x + b.width).toBeGreaterThan(t.x + t.width - 24);
      expect(b.y).toBeLessThan(t.y + 24);
    }
    expect(await page.locator('.md-img').evaluate((el) => getComputedStyle(el).cursor)).toBe('zoom-in');
    expect(errors).toEqual([]);
  });

  test('列より広い画像は、縦横比を保って縮み、列に収まる（真ん中のまま）', async ({ page }) => {
    await openQ1(page, 'wide-image', true);
    const col = await box(column(page));
    const img = await box(page.locator('.md-img'));
    expect(img.width).toBeLessThanOrEqual(col.width + 0.5);
    expect(img.width / img.height).toBeCloseTo(2, 1);
    expect(Math.abs(centerX(img) - centerX(col))).toBeLessThanOrEqual(2);
  });
});

test.describe('拡大表示', () => {
  const dialog = (page: Page) => page.getByRole('dialog', { name: '拡大表示' });
  const stage = (page: Page) => dialog(page).getByTestId('zoom-stage');
  const percent = async (page: Page) =>
    Number.parseInt((await dialog(page).locator('.zv-pct').textContent()) ?? '0', 10);
  const viewCenter = (page: Page) => {
    const v = page.viewportSize();
    if (!v) throw new Error('viewport がありません');
    return { x: v.width / 2, y: v.height / 2 };
  };

  test('図：初期表示は窓の真ん中・ホイールで拡大・ドラッグで移動・ダブルクリック・Esc で閉じて、フォーカスが戻る', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openQ1(page, 'zoom-svg');
    const opener = page.getByRole('button', { name: '拡大表示：図' });
    await opener.focus();
    await page.keyboard.press('Enter'); // キーボードでも開ける
    await expect(dialog(page)).toBeVisible();

    // 初期表示：全体に合わせて、窓の真ん中（図は、窓いっぱいまで）
    const c = viewCenter(page);
    const first = await box(stage(page));
    expect(Math.abs(centerX(first) - c.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(first.y + first.height / 2 - c.y)).toBeLessThanOrEqual(2);
    expect(first.width).toBeGreaterThan(c.x); // 窓の半分より大きい
    const fit = await percent(page);
    await expect(dialog(page).getByRole('button', { name: 'ズームアウト' })).toBeDisabled(); // 全体表示より小さくならない

    // ホイール（カーソルを中心に）で拡大
    await page.mouse.move(c.x + 200, c.y);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => percent(page)).toBeGreaterThan(fit);
    const zoomed = await box(stage(page));
    expect(zoomed.width).toBeGreaterThan(first.width);

    // ドラッグで移動する（ドラッグの終わりでは、閉じない）
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x - 120, c.y - 40, { steps: 6 });
    await page.mouse.up();
    await expect(dialog(page)).toBeVisible();
    const dragged = await box(stage(page));
    expect(dragged.x).toBeLessThan(zoomed.x - 60);

    // ダブルクリックで、全体表示へ戻る（もう一度で、拡大）
    await page.mouse.dblclick(c.x, c.y);
    await expect.poll(() => percent(page)).toBe(fit);
    const refit = await box(stage(page));
    expect(Math.abs(centerX(refit) - c.x)).toBeLessThanOrEqual(2);
    await page.mouse.dblclick(c.x, c.y);
    await expect.poll(() => percent(page)).toBeGreaterThan(fit);

    // キー：0 で全体表示・+ で拡大・上限は 800%
    await page.keyboard.press('0');
    await expect.poll(() => percent(page)).toBe(fit);
    for (let i = 0; i < 20; i++) await page.keyboard.press('+');
    await expect.poll(() => percent(page)).toBe(800);
    await expect(dialog(page).getByRole('button', { name: 'ズームイン' })).toBeDisabled();

    // Esc で閉じる。開いた要素に、フォーカスが戻る
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('図を拡大しても、本文の図は壊れない：複製の id は zoom- で始まり、文書の中で重ならない', async ({ page }) => {
    await openQ1(page, 'zoom-ids');
    const before = await page
      .locator('.md-mermaid-svg svg')
      .first()
      .evaluate((el) => el.outerHTML);
    await page.getByRole('button', { name: '拡大表示：図' }).click();
    await expect(dialog(page)).toBeVisible();
    const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map((e) => e.id));
    expect(new Set(ids).size).toBe(ids.length); // 同じ id が、2 つない
    const zoomIds = await dialog(page)
      .locator('svg [id], svg[id]')
      .evaluateAll((els) => els.map((e) => e.id));
    expect(zoomIds.length).toBeGreaterThan(0);
    expect(zoomIds.every((id) => id.startsWith('zoom-'))).toBe(true);
    // 複製の中の参照（矢印・スタイル）が、すべて、複製の中の id を指している（元を指さない）
    const dangling = await dialog(page)
      .locator('svg')
      .first()
      .evaluate((svg) => {
        const refs = [...svg.querySelectorAll('[marker-end], [marker-start], [fill], [href]')].flatMap((e) =>
          [...e.attributes].map((a) => /url\(#([^)]+)\)|^#(.+)$/.exec(a.value)?.slice(1).find(Boolean)).filter(Boolean),
        );
        return { count: refs.length, missing: refs.filter((id) => !svg.querySelector(`[id="${id}"]`)) };
      });
    expect(dangling.count).toBeGreaterThan(0);
    expect(dangling.missing).toEqual([]);
    await page.keyboard.press('Escape');
    expect(
      await page
        .locator('.md-mermaid-svg svg')
        .first()
        .evaluate((el) => el.outerHTML),
    ).toBe(before);
  });

  test('画像：ボタンでも、画像を押しても開く。初期表示は窓の真ん中。押せない操作（修飾キー・右ボタン・ドラッグ）では、開かない', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openQ1(page, 'zoom-image');
    const img = page.locator('.md-img');
    await img.click({ modifiers: ['Shift'] });
    await expect(dialog(page)).toHaveCount(0);
    await img.click({ button: 'right' });
    await expect(dialog(page)).toHaveCount(0);
    const b0 = await box(img);
    await page.mouse.move(b0.x + 20, b0.y + 40);
    await page.mouse.down();
    await page.mouse.move(b0.x + 60, b0.y + 40, { steps: 4 }); // 4px を超えたドラッグ
    await page.mouse.up();
    await expect(dialog(page)).toHaveCount(0);
    await img.click({ position: { x: 20, y: 40 } });
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('.zv-pct')).toHaveText('200%'); // 読み込みのあと：ラスタ画像は、全体表示で最大 2 倍
    const c = viewCenter(page);
    const b = await box(stage(page));
    expect(Math.abs(centerX(b) - c.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(b.y + b.height / 2 - c.y)).toBeLessThanOrEqual(2);

    // 背景を押すと閉じる
    await page.mouse.click(20, 20);
    await expect(dialog(page)).toHaveCount(0);
    // ボタンから
    await page.getByRole('button', { name: /拡大表示：画面 A/ }).click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: '閉じる' }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('ダークでも、図の地は暗い（紙の色）。画像の地は白', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1100, height: 850 } });
    const page = await context.newPage();
    await openQ1(page, 'zoom-dark');
    await page.getByRole('button', { name: '拡大表示：図' }).click();
    // 色の表記（oklch など）に関わらず、sRGB に直して比べる
    const rgbOf = () =>
      stage(page).evaluate((el) => {
        const ctx = document.createElement('canvas').getContext('2d');
        if (!ctx) throw new Error('canvas が使えません');
        ctx.fillStyle = getComputedStyle(el).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
      });
    const [r = 255, g = 255, b = 255] = await rgbOf();
    expect(r + g + b).toBeLessThan(200);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /拡大表示：画面 A/ }).click();
    expect(await rgbOf()).toEqual([255, 255, 255]);
    await context.close();
  });

  test('スマホ幅（390px・タッチ）：ボタンは押しやすく、拡大表示の道具も窓に収まる。横にはみ出さない', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await openQ1(page, 'zoom-mobile');
    const col = await box(column(page));
    expect(Math.abs(centerX(await box(page.locator('.md-img'))) - centerX(col))).toBeLessThanOrEqual(2);
    expect((await box(page.getByRole('button', { name: /拡大表示：画面 A/ }))).height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: /拡大表示：画面 A/ }).tap();
    await expect(dialog(page)).toBeVisible();
    const tools = await box(dialog(page).getByRole('toolbar'));
    expect(tools.x).toBeGreaterThanOrEqual(0);
    expect(tools.x + tools.width).toBeLessThanOrEqual(390);
    for (const name of ['ズームイン', 'ズームアウト', '全体に合わせる', '閉じる']) {
      expect((await box(dialog(page).getByRole('button', { name }))).height).toBeGreaterThanOrEqual(36);
    }
    await dialog(page).getByRole('button', { name: '閉じる' }).tap();
    await expect(dialog(page)).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
    expect(errors).toEqual([]);
    await context.close();
  });
});

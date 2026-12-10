// 回答の確認画面：全 13 種の形式ごとの見せ方（fixtures の定義と回答ファイル）。種類ごとの表示・「未回答・途中だけ表示」・折りたたみ・幅 1180/390/320 とライト・ダークで、横にはみ出さない。
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { buildApp, writePage } from './support/app-page';

const OUT = '/tmp/oshiete-web-e2e-review';
const FIXTURES = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'test', 'fixtures');
const readFixture = (name: string): string => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

let url = '';
test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
  url = writePage(OUT, 'review', JSON.parse(readFixture('survey.v1.json')));
});

/** 回答ファイルを読み込んで、確認画面を開く */
async function openReview(page: Page): Promise<void> {
  await page.goto(url);
  await page.locator('input[type=file]').first().setInputFiles(path.join(FIXTURES, 'answers.v1.json'));
  // 定義が変わっているなどの警告があれば、確認のダイアログが先に出る（なければ、すぐ確認画面）
  const dialog = page.locator('dialog[open]');
  const review = page.getByRole('heading', { name: '回答の確認' });
  await expect(dialog.or(review)).toBeVisible();
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: '読み込む' }).click();
  await expect(review).toBeVisible();
}
const row = (page: Page, title: string) => page.locator('.rv-item', { has: page.locator('.rv-q', { hasText: title }) });

test.describe('形式ごとの見せ方（1180px）', () => {
  test.use({ viewport: { width: 1180, height: 900 } });

  test('種類ごとに、チップ・メーター・順位・配分・表・リスト・compare の意見とピンが出る', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openReview(page);

    await expect(row(page, '頻度').locator('.av-chip')).toHaveText('その他');
    await expect(row(page, '頻度').locator('.av-quote-text')).toHaveText(['たまに', '月に数回です']);
    await expect(row(page, '使う機能').locator('.av-chips .av-chip')).toHaveText(['A', 'その他']);
    await expect(row(page, '満足ですか').locator('.av-bool')).toHaveAttribute('data-tone', 'positive');
    await expect(row(page, '満足度').getByRole('img', { name: /段階：5 \/ 5（満足）/ })).toBeVisible();
    await expect(row(page, '満足度').locator('.av-step[data-state="chosen"]')).toHaveText('5');
    await expect(row(page, '自由に').locator('.av-quote-text')).toContainText('```js'); // Markdown は、解釈しない
    await expect(row(page, '年齢').locator('.av-pass')).toHaveText('答えたくない');
    await expect(row(page, 'いつから').locator('.av-scalar-text')).toHaveText('2025年4月1日（火）');
    await expect(row(page, '重視する順').locator('.av-ranked li')).toHaveText(['1見た目', '2速さ']);
    await expect(row(page, '重視する順').locator('.av-rest')).toHaveText('順位なし：安さ');
    await expect(row(page, '評価').locator('.av-table tbody tr')).toHaveText(['速さ良い', '見た目悪い']);
    await expect(row(page, '予算の配分').locator('.av-share-value')).toHaveText(['70%', '30%']);
    await expect(row(page, '予算の配分').locator('.av-total')).toHaveText('合計 100%');
    await expect(row(page, '困りごと').locator('.av-list li')).toHaveText(['1遅い', '2高い']);
    const compare = row(page, 'どのデザインが良いですか？');
    await expect(compare.locator('.av-chips .av-chip')).toHaveText('案 A');
    await expect(compare.locator('.av-opinions .av-quote-text')).toHaveText('シンプルすぎる');
    await expect(compare.locator('.av-pins li')).toHaveText(['案 A・画像 2ロゴが小さい', '案 A・図図が細かい']);
    expect(errors).toEqual([]);
  });

  test('要約と「未回答・途中だけ表示」：回答済みの行が隠れ、もう一度押すと戻る', async ({ page }) => {
    await openReview(page);
    await expect(page.locator('.rv-counts')).toContainText('回答 12 / 13 問');
    await expect(page.locator('.rv-counts')).toContainText('未回答 1');
    const toggle = page.getByRole('button', { name: '未回答・途中だけ表示' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.rv-item')).toHaveCount(1);
    await expect(page.locator('.rv-item .rv-q')).toContainText('複数選ぶ');
    await expect(page.getByRole('status').filter({ hasText: '回答済みの 12 問を、隠しています' })).toBeVisible();
    await toggle.click();
    await expect(page.locator('.rv-item')).toHaveCount(13);
  });

  test('長い自由記述は、折りたたまれ、「続きを読む」で全文が出る', async ({ page }) => {
    await openReview(page);
    await row(page, '自由に').getByRole('button', { name: 'この回答を直す' }).click();
    await page
      .getByRole('textbox', { name: '自由に' })
      .fill(Array.from({ length: 10 }, (_, i) => `長い文 ${i + 1}`).join('\n'));
    await page.getByRole('button', { name: '確認に戻る' }).click();
    const memo = row(page, '自由に');
    const quote = memo.locator('.av-quote-text');
    const folded = (await quote.boundingBox())?.height ?? 0;
    await memo.getByRole('button', { name: '続きを読む' }).click();
    await expect(memo.getByRole('button', { name: 'たたむ' })).toHaveAttribute('aria-expanded', 'true');
    expect((await quote.boundingBox())?.height ?? 0).toBeGreaterThan(folded);
    await expect(quote).toContainText('長い文 10');
  });
});

for (const [width, height] of [
  [1180, 900],
  [390, 844],
  [320, 700],
] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`幅 ${width}・${colorScheme}：全 13 問が出て、横にはみ出さない`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme });
      const page = await context.newPage();
      try {
        await openReview(page);
        await expect(page.locator('.rv-item')).toHaveCount(13);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        const wide = await page.evaluate(
          () =>
            [...document.querySelectorAll('.rv-item *')].filter(
              (el) => el.getBoundingClientRect().right > innerWidth + 1,
            ).length,
        );
        expect(wide).toBe(0);
      } finally {
        await context.close();
      }
    });
  }
}

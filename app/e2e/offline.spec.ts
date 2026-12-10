// オフラインの単体 HTML（file://）を、実際の Chrome で、通しで確かめる。
// 導入 → 回答 → リロードで復元 → 確認 → 完了 → 書き出した .answers.md → 「ファイルから読み込む」で復元 → mermaid → スマホ幅 → コンソールエラー 0
import fs from 'node:fs';
import path from 'node:path';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { buildApp, readExample, writePage } from './support/app-page';

const OUT = '/tmp/oshiete-web-e2e-offline';
const TOOL = '受注の管理は、主に何で行っていますか？';

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
});

/** コンソールのエラー・ページの例外を集める */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe('sample.survey.json：通しの流れ', () => {
  test.describe.configure({ mode: 'serial' });
  let url: string;
  let downloaded = '';
  // 保存した回答（localStorage）を、テストをまたいで使うので、同じブラウザの画面を使い続ける
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    url = writePage(OUT, 'sample', readExample('sample.survey.json'));
    context = await browser.newContext();
    page = await context.newPage();
  });
  test.afterAll(async () => {
    await context.close();
  });

  test('導入 → 回答（自動で次へ・数字キー・並べ替え）→ リロードで復元', async () => {
    const errors = watchErrors(page);
    await page.goto(url);
    await expect(page.getByRole('heading', { name: '業務の進め方についてのヒアリング' })).toBeVisible();
    await expect(page.getByText('全 5 問')).toBeVisible();
    await page.getByRole('button', { name: 'はじめる' }).click();

    // 1 問ずつ。単一選択は、選ぶと自動で次へ
    await expect(page.getByRole('heading', { name: TOOL })).toBeVisible();
    await page.getByRole('radio', { name: /Excel/ }).click();
    await expect(page.getByRole('heading', { name: '困っていることを、すべて選んでください' })).toBeVisible();

    // 数字キーで、チェックを 2 つ入れて、Enter で次へ
    await page.keyboard.press('1');
    await page.keyboard.press('3');
    await expect(page.getByRole('checkbox', { name: /二重入力/ })).toBeChecked();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: '繁忙期の作業の負担は、どのくらいですか？' })).toBeVisible();

    // 段階：押すと、自動で次へ
    await page.getByRole('radio', { name: /^4/ }).click();
    await expect(page.getByRole('heading', { name: /上位 3 つ/ })).toBeVisible();

    // 順位：押した順に番号が付く → ↑ で入れ替え
    await page.getByRole('checkbox', { name: /費用が安い/ }).click();
    await page.getByRole('checkbox', { name: /操作が簡単/ }).click();
    await page.getByRole('checkbox', { name: /早く使い始められる/ }).click();
    await page.getByRole('button', { name: '「操作が簡単」を上へ' }).click();
    await expect(page.locator('.rank-list .rl-t').first()).toHaveText('操作が簡単');
    await page.getByRole('button', { name: '次へ' }).click();

    // 左の「質問の一覧」：回答済みの印
    const nav = page.getByRole('navigation', { name: '質問の一覧' });
    await expect(nav.getByRole('button', { name: /受注の管理/ })).toContainText('回答済み');
    await expect(nav.getByRole('button', { name: /一番変えたい/ })).toContainText('未回答');

    await page.getByRole('textbox').fill('入力の手間を減らしたい');
    await page.getByRole('button', { name: '確認へ' }).click();
    await expect(page.getByRole('heading', { name: '回答の確認' })).toBeVisible();

    // リロード：保存した回答が、続きから復元される
    await page.reload();
    await expect(page.getByRole('button', { name: '続きから（5 / 5 問）' })).toBeVisible();
    await page.getByRole('button', { name: '続きから（5 / 5 問）' }).click();
    // 最後にいたページ（最後の質問）から、続く
    await expect(page.getByRole('heading', { name: '一番変えたいことを、自由に書いてください' })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveValue('入力の手間を減らしたい');
    await page.getByRole('button', { name: '確認へ' }).click();
    await expect(page.getByRole('heading', { name: '回答の確認' })).toBeVisible();
    await expect(page.locator('.rv-a', { hasText: '入力の手間を減らしたい' })).toBeVisible();
    await expect(page.locator('.av-ranked li').first()).toHaveText(/^1\s*操作が簡単$/); // 順位のバッジ 1
    expect(errors).toEqual([]);
  });

  test('左の一覧で飛べる・回答すると記号が変わる。確認 → 完了 → 回答ファイルを書き出す', async () => {
    const errors = watchErrors(page);
    await page.goto(url);
    await page.getByRole('button', { name: '続きから（5 / 5 問）' }).click();
    const nav = page.getByRole('navigation', { name: '質問の一覧' });
    await nav.getByRole('button', { name: /一番変えたい/ }).click();
    await expect(page.getByRole('heading', { name: '一番変えたいことを、自由に書いてください' })).toBeVisible();
    await page.getByRole('textbox').fill('');
    await expect(nav.getByRole('button', { name: /一番変えたい/ })).toContainText('未回答');
    await page.getByRole('textbox').fill('入力の手間を減らしたい');
    await expect(nav.getByRole('button', { name: /一番変えたい/ })).toContainText('回答済み');
    await nav.getByRole('button', { name: /受注の管理/ }).click(); // 前へも飛べる
    await expect(page.getByRole('heading', { name: TOOL })).toBeVisible();
    await nav.getByRole('button', { name: '回答の確認' }).click();

    await page.getByRole('button', { name: '完了', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'ご回答ありがとうございました' })).toBeVisible();
    await expect(page.getByText('oshiete@example.com')).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '回答ファイル（.md）' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^sample-hearing-\d{8}-\d{4}\.answers\.md$/);
    const file = path.join(OUT, 'sample.answers.md');
    await download.saveAs(file);
    downloaded = fs.readFileSync(file, 'utf8');
    expect(downloaded).toContain('- [x] **Excel**');
    expect(downloaded).toContain('```json oshiete-answers');
    expect(errors).toEqual([]);
  });

  test('「ファイルから読み込む」で、別の端末のように、回答が復元される', async ({ browser }) => {
    const context = await browser.newContext(); // 保存した回答のない、まっさらなブラウザ
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.goto(url);
    await expect(page.getByRole('button', { name: 'はじめる' })).toBeVisible();
    await page.getByTestId('answers-file').setInputFiles(path.join(OUT, 'sample.answers.md'));
    await expect(page.getByRole('heading', { name: '回答の確認' })).toBeVisible();
    await expect(page.locator('.rv-a', { hasText: '入力の手間を減らしたい' })).toBeVisible();
    await expect(page.locator('.rv-a', { hasText: 'Excel' })).toBeVisible();
    await expect(page.getByRole('button', { name: '完了', exact: true })).toBeEnabled();
    expect(downloaded.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('スマホ幅（390px）：どの画面も、横にはみ出さない。「質問の一覧」はドロワーで開く', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.goto(url);
    expect(await noHorizontalScroll(page)).toBe(true);
    await expect(page.getByRole('navigation', { name: '質問の一覧' })).toHaveCount(0);

    await page.getByRole('button', { name: 'はじめる' }).click();
    await expect(page.getByRole('heading', { name: TOOL })).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);

    await page.getByRole('button', { name: '質問の一覧' }).click();
    const drawer = page.getByRole('dialog', { name: '質問の一覧' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: /繁忙期/ }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('heading', { name: /繁忙期/ })).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);

    await page.getByRole('button', { name: '質問の一覧' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByRole('menuitem', { name: '回答の確認' }).click();
    await expect(page.getByRole('heading', { name: '回答の確認' })).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('ダークでも、アクセント色の定義（theme.accent）でも、崩れない', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'dark', reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.goto(
      writePage(OUT, 'sample-accent', {
        ...readExample('sample.survey.json'),
        id: 'sample-accent',
        theme: { accent: '#e07b00' },
      }),
    );
    await page.getByRole('button', { name: 'はじめる' }).click();
    const accent = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    );
    expect(accent).toBe('#e07b00');
    const onAccent = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--on-accent').trim(),
    );
    expect(onAccent).toBe('#fff');
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
    await context.close();
  });
});

test.describe('showcase.survey.json', () => {
  test('mermaid が SVG になる・compare が案のカードで描かれる。コンソールエラー 0', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(writePage(OUT, 'showcase', readExample('showcase.survey.json')));
    await page.getByRole('button', { name: 'はじめる' }).click();
    await expect(page.locator('.md-mermaid[data-state="done"] svg').first()).toBeVisible();
    await expect(page.getByText('この見本の使い方')).toBeVisible();

    // 図を押すと、拡大ビューア
    await page.locator('.md-mermaid[data-state="done"]').first().click();
    await expect(page.getByRole('dialog', { name: '拡大表示' }).getByTestId('zoom-stage').locator('svg')).toBeVisible();
    await page.keyboard.press('Escape');

    // すべての質問を、一覧から、順に開ける
    const nav = page.getByRole('navigation', { name: '質問の一覧' });
    await nav.getByRole('button', { name: /申請画面は、どのデザイン/ }).click();
    await expect(page.getByText('案 A：一覧').first()).toBeVisible();
    await expect(page.getByText('案 B：カード').first()).toBeVisible();
    await expect(page.locator('.main[data-wide]')).toBeVisible(); // compare を含むページは、本文を広げる
    expect(errors).toEqual([]);
  });

  test('すべての種類の質問が、1 ページ（layout: all）に並んで描かれる', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(
      writePage(OUT, 'showcase-all', { ...readExample('showcase.survey.json'), id: 'showcase-all', layout: 'all' }),
    );
    await page.getByRole('button', { name: 'はじめる' }).click();
    for (const title of [
      'いまの申請は、どの経路が一番多いですか？',
      '大事な順に、並べてください',
      '100 点を、改善したい順に配分してください',
      'いま使っているツールを、思いつくだけ書いてください',
    ]) {
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    }
    await expect(page.locator('.q')).toHaveCount(16); // 説明（info）と、条件で隠れた 1 問を除く
    expect(errors).toEqual([]);
  });
});

// 左の「質問の一覧」：幅の伸縮（取っ手）・畳み（細いレール）・見やすさを、実際の Chrome（file://）で確かめる。
// 取っ手のドラッグ → リロードで復元 → 140px 未満で離すと畳む → 開き直すと元の幅 → レールの記号で飛ぶ → ダブルクリックで既定の幅 → コンソールエラー 0
import fs from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { buildApp, readExample, writePage } from './support/app-page';

const OUT = '/tmp/oshiete-web-e2e-sidebar';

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

const box = async (el: Locator) => {
  const b = await el.boundingBox();
  if (!b) throw new Error('要素が見えません');
  return b;
};

/** full-check（24 問）を開いて、「はじめる」まで進める。`name`：ページごとに別の保存先（localStorage は file:// で共有されるので、各テストの新しい文脈で使う） */
async function openFullCheck(page: Page, name: string): Promise<void> {
  await page.goto(writePage(OUT, name, { ...readExample('full-check.survey.json'), id: `sidebar-${name}` }));
  await page.getByRole('button', { name: 'はじめる' }).click();
  await expect(page.getByRole('navigation', { name: '質問の一覧' })).toBeVisible();
}

const handle = (page: Page) => page.getByRole('separator');
const column = (page: Page) => page.locator('.outline-col');
const width = async (page: Page) => Math.round((await box(column(page))).width);
const nav = (page: Page) => page.getByRole('navigation', { name: '質問の一覧' });

/** 取っ手を、いまの位置から x（窓の左端から）までドラッグする。`release` が false なら、離さない */
async function dragHandleTo(page: Page, x: number, release = true): Promise<void> {
  const b = await box(handle(page));
  await page.mouse.move(b.x + b.width / 2, 300);
  await page.mouse.down();
  await page.mouse.move(x, 300, { steps: 8 });
  if (release) await page.mouse.up();
}

test.describe('広い画面（1280px）', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('取っ手のドラッグで幅が変わる（200〜480px）。リロードで復元。ダブルクリックで既定の幅。矢印キーは 24px ずつ', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openFullCheck(page, 'resize');
    expect(await width(page)).toBe(260);
    await expect(handle(page)).toHaveAttribute('aria-orientation', 'vertical');
    await expect(handle(page)).toHaveAttribute('aria-valuemin', '200');
    await expect(handle(page)).toHaveAttribute('aria-valuemax', '480');
    await expect(handle(page)).toHaveAttribute('aria-valuenow', '260');

    await dragHandleTo(page, 360);
    expect(await width(page)).toBe(360);
    await expect(handle(page)).toHaveAttribute('aria-valuenow', '360');
    // 本文の列が、その分、狭くなる。固定のフッタも、一覧を避ける
    expect((await box(page.locator('.shell-col'))).x).toBeCloseTo(360, 0);
    expect((await box(page.locator('footer.ft'))).x).toBeCloseTo(360, 0);

    // 上限・下限
    await dragHandleTo(page, 900);
    expect(await width(page)).toBe(480);
    await dragHandleTo(page, 170); // 140px 以上：畳まず、下限で止まる
    expect(await width(page)).toBe(200);
    await expect(nav(page)).toBeVisible();

    await dragHandleTo(page, 330);
    await page.reload();
    await page.getByRole('button', { name: /^(はじめる|続きから)/ }).click();
    expect(await width(page)).toBe(330);

    await handle(page).dblclick();
    expect(await width(page)).toBe(260);
    await handle(page).focus();
    await page.keyboard.press('ArrowRight');
    expect(await width(page)).toBe(284);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await width(page)).toBe(236);
    expect(errors).toEqual([]);
  });

  test('140px 未満で離すと畳む：ドラッグ中は琥珀色で知らせ、離すと細いレール。開き直すと、始める前の幅', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openFullCheck(page, 'fold');
    await dragHandleTo(page, 340);
    expect(await width(page)).toBe(340);

    await dragHandleTo(page, 100, false);
    await expect(handle(page)).toHaveClass(/willfold/);
    await expect(handle(page)).toHaveAttribute('aria-valuetext', /離すと畳まれます/);
    await expect(page.getByText('離すと畳まれます')).toHaveCount(0); // ::after の文字（DOM の文字ではない）
    const label = await handle(page).evaluate((el) => getComputedStyle(el, '::after').content);
    expect(label).toContain('離すと畳まれます');
    await page.mouse.move(280, 300, { steps: 4 }); // 戻せば、畳まない
    await expect(handle(page)).not.toHaveClass(/willfold/);
    await page.mouse.move(100, 300, { steps: 4 });
    await page.mouse.up();

    await expect(handle(page)).toHaveCount(0);
    await expect(nav(page)).toHaveCount(0);
    expect(await width(page)).toBe(44);
    const open = page.getByRole('button', { name: '一覧を開く' });
    await expect(open).toBeFocused();
    expect((await box(page.locator('.shell-col'))).x).toBeCloseTo(44, 0);

    // 畳んだ状態も、リロードで残る
    await page.reload();
    await page.getByRole('button', { name: /^(はじめる|続きから)/ }).click();
    expect(await width(page)).toBe(44);
    await page.getByRole('button', { name: '一覧を開く' }).click();
    expect(await width(page)).toBe(340);
    await expect(page.getByRole('button', { name: '質問の一覧を畳む' })).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('「畳む」ボタンで、細いレールになる：状態の記号だけが並び、押すとそこへ飛ぶ。マウスを置くと題が出る', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openFullCheck(page, 'rail');
    await page.getByRole('button', { name: '質問の一覧を畳む' }).click();
    const rail = page.getByRole('complementary', { name: /細い表示/ });
    await expect(rail).toBeVisible();
    expect(await width(page)).toBe(44);
    // 質問ごとに 1 つ（24 問のうち、info の 3 問と、条件で隠れた質問を除く）の記号。まだ答えていないので、細い丸（未回答）
    const items = rail.locator('.ol-rail-item');
    expect(await items.count()).toBeGreaterThan(15);
    await expect(items.first().locator('svg')).toHaveAttribute('data-status', 'unanswered');
    const target = rail.getByRole('button', { name: /Q2 / });
    expect(await target.getAttribute('title')).toMatch(/^Q2 .+（未回答）$/);
    await target.click();
    await expect(page.getByRole('heading', { name: /single（カード）/ })).toBeVisible();
    await expect(target).toHaveAttribute('aria-current', 'true');
    // 答えると、記号が変わる（レールの上で、進み具合が見える）
    await page.getByRole('radio').first().click();
    await expect(target.locator('svg')).toHaveAttribute('data-status', 'answered');
    await expect(target).toHaveAttribute('title', /（回答済み）$/);
    expect(errors).toEqual([]);
  });

  test('節の見出しで節を畳める（リロードで残る）。畳んでも、いまの質問の行は残る。見出しに、答えた数と必須の未回答の数', async ({
    page,
  }) => {
    await openFullCheck(page, 'sections');
    const heading = nav(page).getByRole('button', { name: /^1\. 選ぶ/ });
    await expect(heading).toHaveAttribute('aria-expanded', 'true');
    await expect(heading.locator('.ol-sec-req')).toBeVisible(); // 必須の未回答の数（赤）
    const rows = nav(page).locator('.ol-item[data-qid]');
    const before = await rows.count();
    await heading.click();
    await expect(heading).toHaveAttribute('aria-expanded', 'false');
    expect(await rows.count()).toBeLessThan(before);
    await page.reload();
    await page.getByRole('button', { name: /^(はじめる|続きから)/ }).click();
    await expect(nav(page).getByRole('button', { name: /^1\. 選ぶ/ })).toHaveAttribute('aria-expanded', 'false');
  });

  test('いまの質問が、一覧の見える位置へ、自動でスクロールされる（背の低い窓）', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 520 });
    await openFullCheck(page, 'reveal');
    const side = page.locator('.outline-side');
    expect(await side.evaluate((el) => el.scrollTop)).toBe(0);
    await nav(page).locator('.ol-item[data-qid]').last().click(); // 一覧の、いちばん下の質問へ飛ぶ
    await expect(nav(page).locator('.ol-item[aria-current="true"]')).toBeVisible();
    // 畳んで、開き直す：一覧は、いちばん上から作り直される。それでも、いまの質問が、見える位置にある
    await page.getByRole('button', { name: '質問の一覧を畳む' }).click();
    const rail = page.locator('.ol-rail-list');
    const railCurrent = rail.locator('.ol-rail-item[aria-current="true"]');
    const inFrame = async (frame: Locator, row: Locator) => {
      const f = await box(frame);
      const r = await box(row);
      return r.y >= f.y - 1 && r.y + r.height <= f.y + f.height + 1;
    };
    expect(await inFrame(rail, railCurrent)).toBe(true);
    await page.getByRole('button', { name: '一覧を開く' }).click();
    const current = nav(page).locator('.ol-item[aria-current="true"]');
    expect(await side.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await inFrame(side, current)).toBe(true);
  });

  test('「途中」の質問は、理由を、行の title と読み上げ用の文字に出す。上部に、途中の数も出る', async ({ page }) => {
    await page.goto(
      writePage(OUT, 'partial', {
        id: 'sidebar-partial',
        title: '途中の確認',
        sections: [{ title: '書く', questions: [{ id: 'memo', type: 'text', title: '理由を書く', minLength: 5 }] }],
      }),
    );
    await page.getByRole('button', { name: 'はじめる' }).click();
    await page.getByRole('textbox').fill('ab');
    const row = nav(page).getByRole('button', { name: /理由を書く/ });
    await expect(row).toHaveAttribute('title', '理由を書く（5 字以上で書いてください）');
    await expect(row).toHaveAccessibleName(/途中。5 字以上で書いてください/);
    await expect(nav(page).getByText('途中 1 問')).toBeVisible();
  });
});

test.describe('スマホ幅（390px）', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('一覧は、これまでどおりのドロワー（取っ手もレールもない）。節の畳みは使える', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(writePage(OUT, 'mobile', { ...readExample('full-check.survey.json'), id: 'sidebar-mobile' }));
    await page.getByRole('button', { name: 'はじめる' }).click();
    await expect(page.locator('.outline-col')).toHaveCount(0);
    await page.getByRole('button', { name: '質問の一覧' }).click();
    const drawer = page.getByRole('dialog', { name: '質問の一覧' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('separator')).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: '質問の一覧を畳む' })).toHaveCount(0);
    const heading = drawer.getByRole('button', { name: /^1\. 選ぶ/ });
    await heading.click();
    await expect(heading).toHaveAttribute('aria-expanded', 'false');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
});

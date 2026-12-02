// 入力の形の誤り（メール）と、進み具合の数え方を、実際の Chrome で確かめる（full-check.survey.json）。
import fs from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { buildApp, readExample, writePage } from './support/app-page';

const OUT = '/tmp/oshiete-web-e2e-validation';
const EMAIL_REASON = 'メールアドレスの形式（例：name@example.com）で入力してください';

let url: string;
test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
  url = writePage(OUT, 'full-check', readExample('full-check.survey.json'));
});

/** ヘッダの進みの文字（「回答 22 / 25 問・途中 3 問」） */
const header = (page: Page) => page.locator('.prog-n');
const countsOf = async (page: Page): Promise<[number, number]> => {
  const m = /(\d+) \/ (\d+)/.exec((await header(page).textContent()) ?? '');
  return [Number(m?.[1]), Number(m?.[2])];
};
const card = (page: Page, qid: string) => page.locator(`section.q[data-qid="${qid}"]`);

async function begin(page: Page): Promise<void> {
  await page.goto(url);
  await page.getByRole('button', { name: 'はじめる' }).click();
}

/** 左の「質問の一覧」から、その質問へ */
async function jump(page: Page, qid: string): Promise<void> {
  await page.getByRole('navigation', { name: '質問の一覧' }).locator(`button[data-qid="${qid}"]`).click();
}

/** 利用者が、種類ごとに普通にする答え方（スライダーは動かす・順位は上位 3 つ・表は全部の行・配分は合計 100） */
async function answerLikeUser(page: Page, qid: string, type: string): Promise<void> {
  const w = card(page, qid);
  if (type === 'single' && (await w.locator('select').count())) await w.locator('select').selectOption({ index: 1 });
  else if (type === 'single' || type === 'yesno') await w.getByRole('radio').first().click();
  else if (type === 'multi') {
    await w.getByRole('checkbox').nth(0).click();
    await w.getByRole('checkbox').nth(1).click();
  } else if (type === 'text')
    await w
      .locator('input,textarea')
      .first()
      .fill(qid === 'q_text_short' ? 'a@b.co' : '理由です');
  else if (type === 'scale') {
    if (await w.locator('input[type=range]').count()) {
      await w.locator('input[type=range]').focus();
      await page.keyboard.press('ArrowRight');
    } else await w.getByRole('radio').last().click();
  } else if (type === 'number') await w.locator('input').first().fill('50');
  else if (type === 'date') await w.locator('input').first().fill('2026-01-01');
  else if (type === 'rank') for (let k = 0; k < 3; k++) await w.getByRole('checkbox').nth(k).click();
  else if (type === 'matrix') {
    const rows: Locator = w.locator('.mx-row');
    for (let k = 0; k < (await rows.count()); k++) await rows.nth(k).locator('.pill').first().click();
  } else if (type === 'allocate') {
    const nums = w.locator('input.al-num');
    for (let k = 0; k < (await nums.count()); k++) await nums.nth(k).fill('25');
  } else if (type === 'list') await w.locator('.list-row input').first().fill('Excel');
  else if (type === 'compare') await w.locator('[role=radio],[role=checkbox]').first().click();
}

test.describe('メールの形式', () => {
  test('無効な値は、離れると理由が出て、「次へ」で進めない。有効な値なら、進める', async ({ page }) => {
    await begin(page);
    await jump(page, 'q_text_short');
    const input = page.getByRole('textbox', { name: /メールの形式になっていないと/ });
    await input.fill('これはメールではない');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await input.blur();
    await expect(page.getByRole('alert')).toHaveText(EMAIL_REASON);
    await expect(input).toHaveAttribute('aria-invalid', 'true');

    await page.getByRole('button', { name: '次へ' }).click();
    await expect(input).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText(EMAIL_REASON);

    await input.fill('name@example');
    await page.getByRole('button', { name: '次へ' }).click();
    await expect(input).toBeVisible();

    await input.fill('name@example.com');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: '次へ' }).click();
    await expect(page.getByRole('textbox', { name: /文字数が数えられ/ })).toBeVisible();
  });

  test('空欄は、そのまま進める', async ({ page }) => {
    await begin(page);
    await jump(page, 'q_text_short');
    await page.getByRole('button', { name: '次へ' }).click();
    await expect(page.getByRole('textbox', { name: /文字数が数えられ/ })).toBeVisible();
  });

  test('誤りが残っていると、確認画面の「完了」は押せない。直すと押せる', async ({ page }) => {
    await begin(page);
    await jump(page, 'q_text_short');
    await page.getByRole('textbox', { name: /メールの形式になっていないと/ }).fill('abc');
    await page
      .getByRole('navigation', { name: '質問の一覧' })
      .getByRole('button', { name: /回答の確認/ })
      .click();
    await expect(page.getByRole('button', { name: '完了' })).toBeDisabled();
    await expect(page.getByText('入力の形が正しくないものが 1 問あります')).toBeVisible();
    await page.locator('.missing', { hasText: '入力の形が正しくない' }).getByRole('button').click();
    await page.getByRole('textbox', { name: /メールの形式になっていないと/ }).fill('a@b.co');
    await page.getByRole('button', { name: '確認に戻る' }).click();
    await expect(page.getByText('入力の形が正しくないもの')).toHaveCount(0);
  });
});

test.describe('進み具合', () => {
  test('全問に、利用者どおりに答えると、ヘッダが n / n になる', async ({ page }) => {
    test.setTimeout(180_000);
    await begin(page);
    for (let i = 0; i < 60; i++) {
      const section = page.locator('section.q[data-qid]').first();
      if ((await section.count()) === 0) break;
      const qid = (await section.getAttribute('data-qid')) ?? '';
      const type = /q-(\w+)/.exec((await section.getAttribute('class')) ?? '')?.[1] ?? '';
      await answerLikeUser(page, qid, type);
      await page.waitForTimeout(450); // 選ぶと自動で次へ
      const now = page.locator('section.q[data-qid]').first();
      if ((await now.count()) > 0 && (await now.getAttribute('data-qid')) === qid)
        await page.getByRole('button', { name: /^(次へ|確認へ)$/ }).click();
    }
    await expect(page.getByRole('heading', { name: '回答の確認' })).toBeVisible();
    const [answered, total] = await countsOf(page);
    expect(total).toBeGreaterThanOrEqual(25);
    expect(answered).toBe(total);
    await expect(page.locator('.rv-item .tag:not(.st-answered)')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '完了' })).toBeEnabled();
  });

  test('足りない（途中）ときは、数に入らず、理由が、質問の下に、入力した直後から出る', async ({ page }) => {
    await begin(page);
    await jump(page, 'q_allocate');
    const w = card(page, 'q_allocate');
    const nums = w.locator('input.al-num');
    for (let k = 0; k < 3; k++) await nums.nth(k).fill('25');
    await nums.nth(3).fill('10');
    await expect(w.getByRole('status').filter({ hasText: '合計' })).toHaveText(
      '合計を 100点にしてください（いま 85点）',
    );
    const [answered] = await countsOf(page);
    expect(answered).toBe(0);

    await nums.nth(3).fill('25');
    await expect(w.locator('.q-partial')).toHaveCount(0);
    await expect(header(page)).toContainText('1 /');
  });
});

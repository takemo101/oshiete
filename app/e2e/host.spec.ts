// ホスト型（配布）の画面を、ホスト型のモックサーバー（node:http）で、実際の Chrome から確かめる。
// 画面の外見：AI の部品がない・「匿名で回答中」と締め切り／自動保存／完了 → 提出 → 直す → 出し直す／参照のみ（管理者が止めた・期限）／書き出し。
import fs from 'node:fs';
import path from 'node:path';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { buildApp, readExample } from './support/app-page';
import { type HostMockServer, mermaidFileOf, startHostMockServer } from './support/mock-server';

const OUT = '/tmp/oshiete-web-e2e-host';
const TITLE = '業務の進め方についてのヒアリング';
const TOOL = '受注の管理は、主に何で行っていますか？';
/** 日本時間の 17:00（画面は、この端末の時刻で出す。timezoneId で固定） */
const DEADLINE = '2099-12-20T08:00:00.000Z';
const CLOSED_TITLE = '回答の受け付けは、終了しました';

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_CONNECTION|Failed to load resource/.test(m.text()))
      errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

const start = (options: Omit<Parameters<typeof startHostMockServer>[0], 'outDir' | 'survey' | 'mermaidFile'> = {}) =>
  startHostMockServer({
    outDir: OUT,
    survey: readExample('sample.survey.json'),
    mermaidFile: mermaidFileOf(OUT),
    ...options,
  });
const newContext = (browser: Browser) => browser.newContext({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
const nav = (page: Page) => page.getByRole('navigation', { name: '質問の一覧' });
const heading = (page: Page, name: string) => page.getByRole('heading', { name });

test.describe('配布：答える → 提出 → 直す → 出し直す', () => {
  test.describe.configure({ mode: 'serial' });
  let server: HostMockServer;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];

  test.beforeAll(async ({ browser }) => {
    server = await start({ deadline: DEADLINE });
    context = await newContext(browser);
    page = await context.newPage();
    errors = watchErrors(page);
  });
  test.afterAll(async () => {
    await context.close();
    await server.kill();
  });

  test('開く：「匿名で回答中」と締め切りが出る。AI の部品（AI に送る・ベル）は出ない。SSE につながない', async () => {
    await page.goto(server.url);
    await expect(heading(page, TITLE)).toBeVisible();
    const header = page.locator('header.hd');
    await expect(header.getByText('匿名で回答中')).toBeVisible();
    await expect(header.getByText('12/20 17:00 まで')).toBeVisible();
    await expect(page.getByText('締め切り', { exact: true })).toBeVisible();
    await expect(page.getByText('匿名で、このアンケートのサーバーに保存されます')).toBeVisible();
    await expect(page.getByRole('button', { name: /AI に送る/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /AI からのメッセージ/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'メニュー' }).click();
    await expect(page.getByRole('menuitem', { name: 'AI からのメッセージ' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(server.requests.some((r) => r.path.endsWith('/events'))).toBe(false);
  });

  test('回答すると、自動で保存される（`X-Requested-With` つき）。完了の前は、提出されない', async () => {
    await page.getByRole('button', { name: 'はじめる' }).click();
    await nav(page)
      .getByRole('button', { name: /困っていること/ })
      .click();
    await page.getByRole('checkbox', { name: /二重入力/ }).click();
    await expect.poll(() => server.state.answers).toEqual({ pain: { value: ['double'] } });
    await expect(page.getByText(/^保存しました/)).toBeVisible();
    expect(server.requests.filter((r) => r.method === 'PUT').every((r) => r.requestedWith === 'oshiete')).toBe(true);
    expect(server.submissions).toHaveLength(0);
  });

  test('必須が残っていると、「完了」は押せない。答えると、提出できて、完了の画面になる', async () => {
    await nav(page).getByRole('button', { name: '回答の確認' }).click();
    await expect(heading(page, '回答の確認')).toBeVisible();
    await expect(page.getByRole('button', { name: '完了', exact: true })).toBeDisabled();
    await expect(page.getByText('必須の質問に、まだ答えていないものが 1 問あります')).toBeVisible();
    await page.getByRole('button', { name: 'この回答を直す' }).first().click();
    await expect(heading(page, TOOL)).toBeVisible();
    await page.getByRole('radio', { name: /Excel/ }).click();
    await page.getByRole('button', { name: '確認に戻る' }).click();
    await page.getByRole('button', { name: '完了', exact: true }).click();
    await expect(heading(page, 'ご回答ありがとうございました')).toBeVisible();
    await expect(page.getByText('回答を提出しました。12/20 17:00 まで、')).toBeVisible();
    expect(server.submissions).toHaveLength(1);
    expect(server.submissions[0]).toMatchObject({
      finished: true,
      answers: { tool: { value: 'excel' }, pain: { value: ['double'] } },
    });
    // オフライン用の「返し方」は、出さない
    await expect(page.getByText('返し方')).toHaveCount(0);
  });

  test('完了の画面から、自分の回答を書き出せる（名前は、聞かない）', async () => {
    await expect(page.getByLabel('お名前（任意）')).toHaveCount(0);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '回答ファイル（.md）' }).click(),
    ]);
    const file = path.join(OUT, 'mine.answers.md');
    await download.saveAs(file);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('- [x] **Excel**');
    expect(text).toContain('```json oshiete-answers');
  });

  test('「回答を直す」で戻って、直して、もう一度提出できる', async () => {
    await page.getByRole('button', { name: '回答を直す' }).click();
    await expect(heading(page, '回答の確認')).toBeVisible();
    await page.getByRole('button', { name: 'この回答を直す' }).first().click();
    await page.getByRole('radio', { name: /紙・ホワイトボード/ }).click();
    await page.getByRole('button', { name: '確認に戻る' }).click();
    await page.getByRole('button', { name: '完了', exact: true }).click();
    await expect(heading(page, 'ご回答ありがとうございました')).toBeVisible();
    expect(server.submissions).toHaveLength(2);
    expect(server.submissions[1]).toMatchObject({ finished: true, answers: { tool: { value: 'paper' } } });
    expect(server.state.answers).toMatchObject({ tool: { value: 'paper' } });
  });

  test('別のブラウザ（ブラウザに何も残っていない）で開いても、サーバーの回答が戻る。提出済みと分かる', async ({
    browser,
  }) => {
    const other = await newContext(browser);
    const fresh = await other.newPage();
    const freshErrors = watchErrors(fresh);
    await fresh.goto(server.url);
    await expect(fresh.getByText('提出済みです。締め切りまでは、直して、もう一度出せます。')).toBeVisible();
    await fresh.getByRole('button', { name: /^続きから/ }).click();
    await expect(heading(fresh, 'ご回答ありがとうございました')).toBeVisible();
    await fresh.getByRole('button', { name: '回答を直す' }).click();
    await expect(fresh.locator('.rv-a', { hasText: '紙・ホワイトボード' })).toBeVisible();
    expect(freshErrors).toEqual([]);
    await other.close();
  });

  test('コンソールのエラーが 0', () => {
    expect(errors).toEqual([]);
  });
});

test.describe('参照のみ（管理者が公開を止めた）', () => {
  test.describe.configure({ mode: 'serial' });
  let server: HostMockServer;
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    server = await start();
    context = await newContext(browser);
    page = await context.newPage();
  });
  test.afterAll(async () => {
    await context.close();
    await server.kill();
  });

  test('答えている途中で止められると、次の保存が 409 になり、読み取り専用の完了画面になる（管理者の一言つき）', async () => {
    const errors = watchErrors(page);
    await page.goto(server.url);
    await expect(page.locator('header.hd').getByText('匿名で回答中')).toBeVisible();
    await expect(page.locator('header.hd .hd-host-deadline')).toHaveCount(0); // 締め切りがなければ、出さない
    await page.getByRole('button', { name: 'はじめる' }).click();
    await page.getByRole('radio', { name: /Excel/ }).click();
    await expect.poll(() => server.state.answers).toEqual({ tool: { value: 'excel' } });
    server.close('受け付けは、終わりました。ご協力ありがとうございました。');
    await nav(page)
      .getByRole('button', { name: /困っていること/ })
      .click();
    await page.getByRole('checkbox', { name: /二重入力/ }).click();
    await expect(heading(page, CLOSED_TITLE)).toBeVisible();
    await expect(page.getByText('受け付けは、終わりました。ご協力ありがとうございました。')).toBeVisible();
    await expect(page.locator('header.hd').getByText('参照のみ')).toBeVisible();
    await expect(page.getByRole('button', { name: /AI に送る/ })).toHaveCount(0);
    // 保存できなかった回答は、サーバーに届いていない
    expect(server.state.answers).toEqual({ tool: { value: 'excel' } });
    expect(errors).toEqual([]);
  });

  test('参照のみ：自分の回答を見られる（直す・完了は出ない）。書き出しはできる', async () => {
    await page.getByRole('button', { name: 'あなたの回答を見る' }).click();
    await expect(heading(page, '回答の確認')).toBeVisible();
    await expect(page.getByText('このアンケートは、参照のみです')).toBeVisible();
    await expect(page.locator('.rv-a', { hasText: 'Excel' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'この回答を直す' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '完了', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'メニュー' }).click();
    await expect(page.getByRole('menuitem', { name: '最初からやり直す' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: '途中保存して書き出す' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').getByRole('button', { name: 'JSON（.json）' }).click(),
    ]);
    const file = path.join(OUT, 'closed.answers.json');
    await download.saveAs(file);
    expect(fs.readFileSync(file, 'utf8')).toContain('"excel"');
  });

  test('開いたときから参照のみ（再読み込み）：入力は受け付けず、サーバーへ書き込まない。再開すると、また直せる', async () => {
    const writes = () => server.requests.filter((r) => r.method !== 'GET').length;
    const before = writes();
    await page.reload();
    await expect(heading(page, CLOSED_TITLE)).toBeVisible();
    await page.getByRole('button', { name: 'あなたの回答を見る' }).click();
    expect(writes()).toBe(before);
    server.open();
    await page.reload();
    await expect(page.locator('header.hd').getByText('匿名で回答中')).toBeVisible();
    await page.getByRole('button', { name: /^続きから/ }).click();
    await expect(
      page.getByRole('checkbox', { name: /二重入力/ }).or(page.getByRole('radio', { name: /Excel/ })),
    ).toBeVisible();
  });
});

test.describe('締め切り', () => {
  test('過ぎている：開いたときから参照のみ。「期限が過ぎました」を出す', async ({ browser }) => {
    const server = await start({ deadline: '2020-01-01T00:00:00.000Z' });
    const context = await newContext(browser);
    const page = await context.newPage();
    const errors = watchErrors(page);
    try {
      await page.goto(server.url);
      await expect(heading(page, CLOSED_TITLE)).toBeVisible();
      await expect(page.getByText('期限が過ぎました。このアンケートは、回答を受け付けていません。')).toBeVisible();
      await expect(page.locator('header.hd').getByText('参照のみ')).toBeVisible();
      await expect(page.getByRole('button', { name: '完了', exact: true })).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await server.kill();
    }
  });

  test('答えている間に過ぎる：その時刻に、読み取り専用になる', async ({ browser }) => {
    const server = await start({ deadline: new Date(Date.now() + 5000).toISOString() });
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await page.goto(server.url);
      await expect(page.locator('header.hd .hd-host-deadline')).toContainText('まで');
      await page.getByRole('button', { name: 'はじめる' }).click();
      await page.getByRole('radio', { name: /Excel/ }).click();
      await expect(heading(page, CLOSED_TITLE)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('期限が過ぎました。このアンケートは、回答を受け付けていません。')).toBeVisible();
    } finally {
      await context.close();
      await server.kill();
    }
  });
});

test.describe('招待（記名）', () => {
  test('導入で記名と言い、ヘッダーに名前を出す。名前の HTML は文字のまま。提出 → 直す → 出し直しは、配布と同じ', async ({
    browser,
  }) => {
    const name = '山田 <b>太郎</b>';
    const server = await start({ respondent: { kind: 'invite', name } });
    const context = await newContext(browser);
    const page = await context.newPage();
    const errors = watchErrors(page);
    try {
      await page.goto(server.url);
      await expect(page.locator('.privacy')).toHaveText(
        `${name}さんとして回答しています。この URL は、あなた専用です。ほかの人に教えないでください。回答は、お名前と結びついて記録されます。途中の回答は自動で保存され、最後に「完了」を押すと、提出になります。`,
      );
      await expect(page.locator('.privacy b')).toHaveCount(0);
      await expect(page.locator('header.hd .hd-host-name')).toHaveText(name);
      await expect(page.getByText('匿名')).toHaveCount(0);
      await expect(page.getByLabel('お名前')).toHaveCount(0);

      await page.getByRole('button', { name: 'はじめる' }).click();
      await page.getByRole('radio', { name: /Excel/ }).click();
      await nav(page).getByRole('button', { name: '回答の確認' }).click();
      await page.getByRole('button', { name: '完了', exact: true }).click();
      await expect(heading(page, 'ご回答ありがとうございました')).toBeVisible();
      await page.getByRole('button', { name: '回答を直す' }).click();
      await page.getByRole('button', { name: 'この回答を直す' }).first().click();
      await page.getByRole('radio', { name: /紙・ホワイトボード/ }).click();
      await page.getByRole('button', { name: '確認に戻る' }).click();
      await page.getByRole('button', { name: '完了', exact: true }).click();
      await expect(heading(page, 'ご回答ありがとうございました')).toBeVisible();
      expect(server.submissions).toHaveLength(2);
      expect(server.submissions[1]).toMatchObject({ answers: { tool: { value: 'paper' } } });
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await server.kill();
    }
  });

  test('スマホ幅：長い名前でも、ヘッダーは横にはみ出さない', async ({ browser }) => {
    const server = await start({ respondent: { kind: 'invite', name: 'とても長い名前の人'.repeat(5) } });
    const context = await browser.newContext({ timezoneId: 'Asia/Tokyo', viewport: { width: 390, height: 800 } });
    const page = await context.newPage();
    try {
      await page.goto(server.url);
      await expect(page.locator('header.hd .hd-host-who')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      const box = await page.locator('header.hd .hd-host-who').boundingBox();
      expect(box && box.x + box.width).toBeLessThanOrEqual(390);
    } finally {
      await context.close();
      await server.kill();
    }
  });

  test('匿名（respondent なし）の配布：導入・ヘッダーは「匿名」', async ({ browser }) => {
    const server = await start();
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await page.goto(server.url);
      await expect(page.locator('header.hd').getByText('匿名で回答中')).toBeVisible();
      await expect(page.getByText('さんとして回答しています')).toHaveCount(0);
    } finally {
      await context.close();
      await server.kill();
    }
  });
});

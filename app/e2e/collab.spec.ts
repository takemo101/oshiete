// 共同回答（`share:"collaborate"`）の画面を、共同回答のモックサーバー（node:http・本物の SSE）で、2 つのブラウザ（別々の Cookie）から、実際の Chrome で確かめる。
// 名前を聞く・「いま n 人」・変更がすぐ相手に出る・「◯◯さんが編集中」・入力中の質問の「更新しました／反映する」・提出の知らせ・切断中の入力と送り直し・終了（closed）で読み取り専用。
import fs from 'node:fs';
import path from 'node:path';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { buildAnswersDoc, emptySheet, parseSurvey, toAnswersFile } from '../src/shared';
import { buildApp, readExample } from './support/app-page';
import { mermaidFileOf, type RoomMockServer, startRoomMockServer } from './support/mock-server';

const OUT = '/tmp/oshiete-web-e2e-collab';
const TITLE = '業務の進め方についてのヒアリング';
const NAME_LABEL = '名前（任意・表示用です）';
const CLOSED_TITLE = '回答の受け付けは、終了しました';

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_CONNECTION|Failed to load resource|EventSource/.test(m.text()))
      errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

const start = () =>
  startRoomMockServer({ outDir: OUT, survey: readExample('sample.survey.json'), mermaidFile: mermaidFileOf(OUT) });
const newContext = (browser: Browser) => browser.newContext({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
const nav = (page: Page) => page.getByRole('navigation', { name: '質問の一覧' });
const heading = (page: Page, name: string) => page.getByRole('heading', { name });
const header = (page: Page) => page.locator('header.hd');
const card = (page: Page, qid: string) => page.locator(`[data-qid="${qid}"]`);
const wishBox = (page: Page) => page.getByRole('textbox', { name: /一番変えたいこと/ });

/** 名前を入れて、「はじめる」（または「続きから」）で入る */
async function enter(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await expect(heading(page, TITLE)).toBeVisible();
  await page.getByLabel(NAME_LABEL).fill(name);
  await page.getByRole('button', { name: /^(はじめる|続きから)/ }).click();
}

const goTo = (page: Page, title: RegExp) => nav(page).getByRole('button', { name: title }).click();

test.describe('2 人で、同じ回答を編集する', () => {
  test.describe.configure({ mode: 'serial' });
  let server: RoomMockServer;
  let ctxA: BrowserContext;
  let ctxB: BrowserContext;
  let a: Page;
  let b: Page;
  let errorsA: string[];
  let errorsB: string[];

  test.beforeAll(async ({ browser }) => {
    server = await start();
    ctxA = await newContext(browser);
    ctxB = await newContext(browser);
    a = await ctxA.newPage();
    b = await ctxB.newPage();
    errorsA = watchErrors(a);
    errorsB = watchErrors(b);
  });
  test.afterAll(async () => {
    await ctxA.close();
    await ctxB.close();
    await server.kill();
  });

  test('入るとき、名前を聞く。ヘッダーに「共同回答中・いま n 人」。押すと、名前の一覧', async () => {
    await a.goto(server.url);
    await expect(heading(a, TITLE)).toBeVisible();
    await expect(a.getByLabel(NAME_LABEL)).toBeVisible();
    // AI の部品・配布の表示は、出ない
    await expect(a.getByRole('button', { name: /AI に送る/ })).toHaveCount(0);
    await expect(header(a).getByText('匿名で回答中')).toHaveCount(0);
    await expect(a.getByRole('button', { name: '最初からやり直す' })).toHaveCount(0);
    await expect(a.getByRole('button', { name: '回答ファイルを読み込む' })).toBeVisible(); // 共有の回答への読み込み

    await a.getByLabel(NAME_LABEL).fill('田中');
    await a.getByRole('button', { name: 'はじめる' }).click();
    await expect(header(a).getByRole('button', { name: '共同回答中・いま 1 人' })).toBeVisible();

    await enter(b, server.url, '鈴木');
    await expect(header(a).getByRole('button', { name: '共同回答中・いま 2 人' })).toBeVisible();
    await expect(header(b).getByRole('button', { name: '共同回答中・いま 2 人' })).toBeVisible();

    await header(b)
      .getByRole('button', { name: /共同回答中/ })
      .click();
    const list = b.getByRole('list', { name: '参加している人' });
    await expect(list.getByRole('listitem')).toHaveText(['田中', '鈴木あなた']);
    await b.keyboard.press('Escape');
    await expect(list).toBeHidden();
  });

  test('名前は、このブラウザに覚える（開き直すと、入っている）。AI の部品・SSE 以外の通信は、`X-Requested-With` つき', async () => {
    await a.reload();
    await expect(a.getByLabel(NAME_LABEL)).toHaveValue('田中');
    await a.getByRole('button', { name: /^続きから|^はじめる/ }).click();
    const writes = server.requests.filter((r) => r.method === 'POST');
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((r) => r.requestedWith === 'oshiete')).toBe(true);
  });

  test('片方の変更は、すぐ、もう片方に出る。触っている質問に「◯◯さんが編集中」', async () => {
    await expect(a.getByRole('radio', { name: /Excel/ })).toBeVisible();
    await expect(b.getByRole('radio', { name: /Excel/ })).toBeVisible();
    await a.getByRole('radio', { name: /Excel/ }).click();
    await expect(b.getByRole('radio', { name: /Excel/ })).toBeChecked();
    await expect.poll(() => server.answers().tool).toMatchObject({ value: 'excel', status: 'answered' });

    // 「編集中」は、答えている最中の質問に出る（1 つ選ぶと次へ進む質問では、進むと、消える）
    await goTo(a, /困っていること/);
    await goTo(b, /困っていること/);
    await a.getByRole('checkbox', { name: /二重入力/ }).click();
    await expect(b.getByRole('checkbox', { name: /二重入力/ })).toBeChecked();
    await expect(card(b, 'pain').locator('.tag.editing')).toHaveText('田中さんが編集中');
    await expect(card(a, 'pain').locator('.tag.editing')).toHaveCount(0); // 自分には、出ない

    // 別の質問へ移ると、「編集中」は消える
    await goTo(a, /繁忙期/);
    await expect(card(b, 'pain').locator('.tag.editing')).toHaveCount(0);
  });

  test('入力中の質問は、上書きしない：「◯◯さんが更新しました」と「反映する」。触っていない質問は、すぐ変わる', async () => {
    await goTo(a, /一番変えたいこと/);
    await goTo(b, /一番変えたいこと/);
    await wishBox(b).click();
    await wishBox(b).pressSequentially('鈴木の下書き');
    await wishBox(a).fill('田中の内容');

    // B は、入力中：自分の文字を残し、知らせる
    await expect(b.getByText('田中さんが更新しました')).toBeVisible();
    await expect(wishBox(b)).toHaveValue('鈴木の下書き');

    await b.getByRole('button', { name: '反映する' }).click();
    await expect(wishBox(b)).toHaveValue('田中の内容');
    await expect(b.getByText('田中さんが更新しました')).toHaveCount(0);

    // 反映したあとに、書き足すと、それが部屋の回答になる（後勝ち）
    await wishBox(b).click();
    await wishBox(b).press('End');
    await wishBox(b).pressSequentially('＋鈴木');
    await expect.poll(() => server.answers().wish?.value).toBe('田中の内容＋鈴木');
  });

  test('入力をやめる（ほかへフォーカスが移る）と、持っていた更新が、入る', async () => {
    // A は、入力中だった：B の書き足しは、知らせだけを出していた。ほかへ移ると、取り込む
    await a.getByRole('button', { name: '共同回答中・いま 2 人' }).focus();
    await expect(wishBox(a)).toHaveValue('田中の内容＋鈴木');
  });

  test('「完了」を押すと、提出になり、もう片方に「◯◯さんが提出しました」が出る。提出後も、編集できる', async () => {
    await a.getByRole('button', { name: '共同回答中・いま 2 人' }).blur();
    await nav(a).getByRole('button', { name: '回答の確認' }).click();
    await a.getByRole('button', { name: '完了', exact: true }).click();
    await expect(heading(a, 'ご回答ありがとうございました')).toBeVisible();
    await expect(b.locator('.toast')).toHaveText('田中さんが提出しました');
    expect(server.submissions).toEqual([expect.objectContaining({ name: '田中' })]);
    await expect(a.locator('.toast')).not.toHaveText('田中さんが提出しました'); // 自分には、出さない

    // 提出後も、編集できる
    await goTo(b, /受注の管理/);
    await b.getByRole('radio', { name: /紙・ホワイトボード/ }).click();
    await expect.poll(() => server.answers().tool).toMatchObject({ value: 'paper' });
  });

  test('切断中の入力は、画面に残り、つながったら、順に送り直される。「再接続中…」を出す', async () => {
    await goTo(b, /受注の管理/);
    await expect(b.getByRole('radio', { name: /紙・ホワイトボード/ })).toBeChecked();
    server.offline(true);
    await expect(header(b).getByText('再接続中…')).toBeVisible();
    const before = server.ops.length;
    await b.getByRole('radio', { name: /システム/ }).click();
    await goTo(b, /一番変えたいこと/);
    await wishBox(b).fill('切断中に書いた');
    await expect(b.getByText(/サーバーにつながっていません/)).toBeVisible();
    await expect(wishBox(b)).toHaveValue('切断中に書いた');
    expect(server.ops.length).toBe(before);

    server.offline(false);
    await expect.poll(() => server.answers().wish?.value, { timeout: 20_000 }).toBe('切断中に書いた');
    expect(server.answers().tool).toMatchObject({ value: 'system' });
    // 直した順（受注の管理 → 自由記述）に、送られている
    const sent = server.ops.slice(before).flatMap((o) => o.qids);
    expect(sent.indexOf('tool')).toBeGreaterThanOrEqual(0);
    expect(sent.indexOf('tool')).toBeLessThan(sent.indexOf('wish'));
    await expect(header(b).getByText('再接続中…')).toBeHidden({ timeout: 20_000 });
    await expect(b.getByText(/サーバーにつながっていません/)).toHaveCount(0);
    // A にも、届く
    await a.getByRole('button', { name: '回答を直す' }).click(); // A は、提出して、完了の画面にいた
    await expect(a.locator('.rv-a', { hasText: '切断中に書いた' })).toBeVisible({ timeout: 20_000 });
  });

  test('管理者が公開を止める（closed）：すぐ、両方が読み取り専用になる。書き込みは、もう、しない', async () => {
    const posts = () => server.requests.filter((r) => r.method === 'POST').length;
    server.close('受け付けは、終わりました。');
    await expect(heading(a, CLOSED_TITLE)).toBeVisible();
    await expect(heading(b, CLOSED_TITLE)).toBeVisible();
    await expect(a.getByText('受け付けは、終わりました。')).toBeVisible();
    await expect(header(a).getByText('参照のみ')).toBeVisible();
    await expect(header(a).getByRole('button', { name: /共同回答中/ })).toHaveCount(0);
    await expect(header(a).getByText('再接続中…')).toBeHidden(); // 終わった部屋には、つなぎ直さない
    await a.waitForTimeout(1500);
    expect(server.sseClients()).toBe(0);
    const before = posts();
    await a.getByRole('button', { name: '回答を見る' }).click();
    await expect(heading(a, '回答の確認')).toBeVisible();
    await expect(a.getByRole('button', { name: 'この回答を直す' })).toHaveCount(0);
    await expect(a.locator('.rv-a', { hasText: '切断中に書いた' })).toBeVisible();
    expect(posts()).toBe(before);
  });

  test('コンソールのエラーが 0', () => {
    expect(errorsA).toEqual([]);
    expect(errorsB).toEqual([]);
  });
});

test.describe('名前を空にして入る', () => {
  test('「匿名」で参加する。名前は、送る内容にも「匿名」', async ({ browser }) => {
    const server = await start();
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await page.goto(server.url);
      await page.getByRole('button', { name: 'はじめる' }).click();
      await page.getByRole('radio', { name: /Excel/ }).click();
      await expect.poll(() => server.ops.at(-1)?.name).toBe('匿名');
      await header(page)
        .getByRole('button', { name: /共同回答中/ })
        .click();
      await expect(page.getByRole('list', { name: '参加している人' }).getByRole('listitem')).toHaveText(['匿名あなた']);
    } finally {
      await context.close();
      await server.kill();
    }
  });

  test('名前を入れて、「はじめる」を押さずに、左の一覧から質問へ入っても、その名前になる（「匿名」にならない）', async ({
    browser,
  }) => {
    const server = await start();
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await page.goto(server.url);
      await page.getByLabel(NAME_LABEL).fill('田中');
      await goTo(page, /受注の管理/);
      await page.getByRole('radio', { name: /Excel/ }).click();
      await expect.poll(() => server.ops.at(-1)?.name).toBe('田中');
      await header(page)
        .getByRole('button', { name: /共同回答中/ })
        .click();
      await expect(page.getByRole('list', { name: '参加している人' }).getByRole('listitem')).toHaveText(['田中あなた']);
    } finally {
      await context.close();
      await server.kill();
    }
  });
});

test.describe('回答ファイルの読み込み（共同回答）', () => {
  test('導入の「回答ファイルを読み込む」：ファイルにある質問だけが、共有の回答に上書きされ、ほかの人の回答は、消えない', async ({
    browser,
  }) => {
    const server = await start();
    const ctxA = await newContext(browser);
    const ctxB = await newContext(browser);
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();
    const errors = watchErrors(a);
    try {
      await enter(b, server.url, '田中');
      await goTo(b, /一番変えたい/);
      await wishBox(b).fill('田中の要望');
      await expect.poll(() => server.answers().wish?.value).toBe('田中の要望');

      // 別の端末（オフライン）で集めた回答ファイル：受注の管理（tool）と、負担（load）だけ
      const survey = readExample('sample.survey.json');
      const parsed = parseSurvey(survey);
      if (!parsed.ok) throw new Error('定義を読めません');
      const sheet = { ...emptySheet(), answers: { tool: { value: 'paper' }, load: { value: 4 } } };
      const file = path.join(OUT, 'offline.answers.md');
      fs.writeFileSync(file, toAnswersFile(parsed.value.survey, buildAnswersDoc(parsed.value.survey, sheet)));

      await a.goto(server.url);
      await expect(heading(a, TITLE)).toBeVisible();
      await a.getByLabel(NAME_LABEL).fill('私');
      const [chooser] = await Promise.all([
        a.waitForEvent('filechooser'),
        a.getByRole('button', { name: '回答ファイルを読み込む' }).click(),
      ]);
      await chooser.setFiles(file);
      const dialog = a.getByRole('dialog', { name: '回答ファイルを読み込みますか？' });
      await expect(dialog).toContainText(
        '共有の回答を、ファイルの内容で上書きします。いま、ほかの人も編集しています。上書きされる質問は 2 問です。',
      );
      await dialog.getByRole('button', { name: '読み込む' }).click();
      await expect(heading(a, '回答の確認')).toBeVisible();

      await expect.poll(() => server.answers().tool?.value).toBe('paper');
      await expect.poll(() => server.answers().load?.value).toBe(4);
      expect(server.answers().wish?.value).toBe('田中の要望'); // ファイルにない質問は、そのまま
      const sent = server.ops.filter((o) => o.name === '私').flatMap((o) => o.qids);
      expect(sent.sort()).toEqual(['load', 'tool']);
      await expect(b.getByText('私さんが更新しました')).toHaveCount(0); // 田中の画面：触っていない質問は、すぐ変わる
      await goTo(b, /受注の管理/);
      await expect(b.getByRole('radio', { name: /紙・ホワイトボード/ })).toBeChecked();
      expect(errors).toEqual([]);
    } finally {
      await ctxA.close();
      await ctxB.close();
      await server.kill();
    }
  });
});

// AI モード（サーバー）の画面を、モックサーバー（node:http）で、実際の Chrome から確かめる。
// 途中送信・送信 → 待機 → SSE で新しい節へ・回答の途中の非同期の追加（勝手に移動しない）・メッセージだけの返事・closed・接続失敗。
import fs from 'node:fs';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { buildApp, readExample } from './support/app-page';
import { type MockServer, mermaidFileOf, startMockServer } from './support/mock-server';

const OUT = '/tmp/oshiete-web-e2e-live';
const TOOL = '受注の管理は、主に何で行っていますか？';
const PAIN = '困っていることを、すべて選んでください';
const WISH = '一番変えたいことを、自由に書いてください';

const followUp = (id: string, title: string) => ({
  title: '深掘り',
  description: 'ありがとうございます。もう少し教えてください。',
  questions: [{ id, type: 'text', title }],
});

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    // サーバーを止めたときの、接続失敗の記録は、想定内（画面は、警告を出す）
    if (m.type() === 'error' && !/ERR_CONNECTION|Failed to load resource|EventSource/.test(m.text()))
      errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

const send = (page: Page) => page.getByRole('button', { name: /^AI に送る/ }).first();

test.describe('AI モードの往復', () => {
  test.describe.configure({ mode: 'serial' });
  let server: MockServer;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];

  test.beforeAll(async ({ browser }) => {
    server = await startMockServer({
      outDir: OUT,
      survey: readExample('sample.survey.json'),
      mermaidFile: mermaidFileOf(OUT),
    });
    context = await browser.newContext();
    page = await context.newPage();
    errors = watchErrors(page);
  });
  test.afterAll(async () => {
    await context.close();
    await server.kill();
  });

  test('開く：サーバーの状態を取り込み、SSE につなぐ。ヘッダの「AI に送る」は、送る内容がなければ押せない', async () => {
    await page.goto(server.url);
    await expect(page.getByRole('heading', { name: '業務の進め方についてのヒアリング' })).toBeVisible();
    await expect(page.getByText('サーバーに保存されます')).toBeVisible();
    await expect(send(page)).toBeDisabled();
    await expect.poll(() => server.sseClients()).toBe(1);
  });

  test('回答すると、500ms のデバウンスで、サーバーに保存される。ヘッダは「未送信 n 問」', async () => {
    await page.getByRole('button', { name: 'はじめる' }).click();
    // 途中まで：必須（受注の管理）は答えず、後ろの質問から答える
    await page
      .getByRole('navigation', { name: '質問の一覧' })
      .getByRole('button', { name: /困っていること/ })
      .click();
    await page.getByRole('checkbox', { name: /二重入力/ }).click();
    await expect(send(page)).toHaveText('AI に送る（未送信 1 問）');
    await expect.poll(() => server.state.answers).toEqual({ pain: { value: ['double'] } });
    await expect(page.getByText(/^保存しました/)).toBeVisible();
  });

  test('途中送信：必須が残っていても、回答の途中のページから送れて、待機画面になる', async () => {
    await send(page).click();
    await expect(page.getByRole('heading', { name: 'AI が次の質問を考えています…' })).toBeVisible();
    expect(server.submissions).toHaveLength(1);
    expect(server.submissions[0]).toMatchObject({ finished: false, answers: { pain: { value: ['double'] } } });
    await expect(send(page)).toBeDisabled(); // 送った直後は、送る内容がない
  });

  test('待機中の再読み込みで、待機画面が復元される。返事待ちの間も、質問を見て直せて、また送れる', async () => {
    await page.reload();
    await expect(page.getByRole('heading', { name: 'AI が次の質問を考えています…' })).toBeVisible();
    await page
      .getByRole('navigation', { name: '質問の一覧' })
      .getByRole('button', { name: /受注の管理/ })
      .click();
    await page.getByRole('radio', { name: /Excel/ }).click(); // 確認画面から来ていないが、待機中の編集：自動では進まない
    await expect(send(page)).toHaveText('AI に送る（未送信 1 問）');
    await page
      .getByRole('navigation', { name: '質問の一覧' })
      .getByRole('button', { name: /困っていること/ })
      .click();
    await expect(page.getByRole('checkbox', { name: /二重入力/ })).toBeChecked();
  });

  test('AI の返事（待機中）：新しい節の最初の質問へ移り、AI のメッセージ（節の説明・メッセージ）が見える', async () => {
    await page.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: 'はじめに' }).click();
    await send(page).click();
    await expect(page.getByRole('heading', { name: 'AI が次の質問を考えています…' })).toBeVisible();
    expect(server.submissions).toHaveLength(2);
    server.apply({
      append: [followUp('deep1', '導入の障害は、何だと思いますか？')],
      message: 'ここまでありがとうございます。**深掘り**の質問です。',
    });
    await expect(page.getByRole('heading', { name: '導入の障害は、何だと思いますか？' })).toBeVisible();
    await expect(page.getByText('ありがとうございます。もう少し教えてください。')).toBeVisible();
    await expect(page.getByText('AI からの追加の質問')).toBeVisible();
    await expect(page.getByText('AI から新しい質問が届きました（1 問）')).toBeVisible();
    await expect(page.getByText('ここまでありがとうございます')).toBeHidden(); // メッセージは、画面をふさがない
    await page.getByRole('button', { name: 'AI からのメッセージ（未読 1 件）' }).click();
    const dialog = page.getByRole('dialog', { name: 'AI からのメッセージ' });
    await expect(dialog.locator('strong')).toHaveText('深掘り');
    await dialog.getByRole('button', { name: '閉じる' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'AI からのメッセージ', exact: true })).toBeVisible(); // 未読の印が消える
  });

  test('回答の途中の非同期の追加：勝手にページを移さず、トーストと「新着」の印だけ。開くと印が消える', async () => {
    await page
      .getByRole('navigation', { name: '質問の一覧' })
      .getByRole('button', { name: /一番変えたい/ })
      .click();
    await expect(page.getByRole('heading', { name: WISH })).toBeVisible();
    await page.getByRole('textbox').fill('書いている途中');
    server.apply({ append: [followUp('deep2', '費用の目安はありますか？')], answered: false });
    await expect(page.getByText('AI から新しい質問が届きました（1 問）')).toBeVisible();
    await expect(page.getByRole('heading', { name: WISH })).toBeVisible(); // 移っていない
    await expect(page.getByRole('textbox')).toHaveValue('書いている途中'); // 入力も、消えない
    const item = page.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: /費用の目安/ });
    await expect(item).toContainText('新着');
    await item.click();
    await expect(page.getByRole('heading', { name: '費用の目安はありますか？' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: /費用の目安/ }),
    ).not.toContainText('新着');
  });

  test('メッセージだけの返事（次の質問をしない）：確認画面でメッセージを見せ、セッションは続く', async () => {
    await page.getByRole('textbox').fill('約 100 万円');
    await send(page).click();
    await expect(page.getByRole('heading', { name: 'AI が次の質問を考えています…' })).toBeVisible();
    server.apply({ message: 'ここまでで十分です。**追加の質問は、ありません。**' });
    await expect(page.getByRole('heading', { name: '回答の確認' })).toBeVisible();
    // ベルから読む（履歴つき）
    await page.getByRole('button', { name: /^AI からのメッセージ（未読/ }).click();
    const history = page.getByRole('dialog', { name: 'AI からのメッセージ' });
    await expect(history).toContainText('ここまでで十分です');
    await expect(history).toContainText('深掘り');
    await history.getByRole('button', { name: '閉じる' }).click();
    // セッションは続く：直して、また送れる
    await expect(send(page)).toBeDisabled();
  });

  test('接続失敗：サーバーが止まると、警告と「再接続中」を出し、回答は画面に残る', async () => {
    await server.kill();
    await expect(page.getByText('再接続中…')).toBeVisible({ timeout: 15_000 });
    await page
      .getByRole('navigation', { name: '質問の一覧' })
      .getByRole('button', { name: /一番変えたい/ })
      .click();
    await page.getByRole('textbox').fill('サーバーが落ちたあとの回答');
    await expect(page.getByText(/AI につながっていません/)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('textbox')).toHaveValue('サーバーが落ちたあとの回答');
    await expect(page.getByText(/ブラウザに保存しました/)).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('closed と読み込み失敗', () => {
  test('AI が終えると、完了画面になる。回答は、見るだけで見られ（直す・送る操作なし）、ベルは使える。再読み込みでも同じ', async ({
    page,
  }) => {
    const server = await startMockServer({
      outDir: OUT,
      survey: readExample('sample.survey.json'),
      mermaidFile: mermaidFileOf(OUT),
    });
    try {
      await page.goto(server.url);
      await page.getByRole('button', { name: 'はじめる' }).click();
      await page.getByRole('radio', { name: /Excel/ }).click();
      await expect(page.getByRole('heading', { name: PAIN })).toBeVisible();
      await expect.poll(() => server.sseClients()).toBe(1);
      await expect.poll(() => server.state.answers).toEqual({ tool: { value: 'excel' } });
      server.apply({ message: '**最後の**メッセージです。', answered: false });
      server.close('ご協力ありがとうございました。次回は来月です。');
      await expect(page.getByRole('heading', { name: 'ご協力ありがとうございました' })).toBeVisible();
      await expect(page.getByText('次回は来月です。')).toBeVisible();
      await expect(page.getByRole('button', { name: /^AI に送る/ })).toHaveCount(0);

      // 回答を見る：一覧に回答があり、直す・完了・送る・入力の部品は、ひとつもない
      await page.getByRole('button', { name: '回答を見る' }).click();
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { name: '回答の確認' })).toBeVisible();
      await expect(main.getByText('Excel')).toBeVisible();
      await expect(page.getByRole('button', { name: /直す/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^(完了|AI に送る)/ })).toHaveCount(0);
      await expect(page.getByRole('radio')).toHaveCount(0);
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      await expect(page.getByRole('textbox')).toHaveCount(0);

      // 質問の一覧からは、その質問の行へ（入力画面には、ならない）
      await page
        .getByRole('navigation', { name: '質問の一覧' })
        .getByRole('button', { name: /困っていること/ })
        .click();
      await expect(main.getByRole('heading', { name: '回答の確認' })).toBeVisible();
      await expect(page.getByRole('checkbox')).toHaveCount(0);

      // ベルは、終了後も使える
      await page.getByRole('button', { name: /^AI からのメッセージ/ }).click();
      const dialog = page.getByRole('dialog', { name: 'AI からのメッセージ' });
      await expect(dialog).toContainText('メッセージです。');
      await dialog.getByRole('button', { name: '閉じる' }).click();

      // 戻る：完了画面（AI の終了のメッセージが残っている）
      await page.getByRole('button', { name: '戻る' }).click();
      await expect(page.getByText('次回は来月です。')).toBeVisible();

      // 閉じたあとの再読み込みでも、完了画面から、回答を見られる
      await page.reload();
      await expect(page.getByRole('heading', { name: 'ご協力ありがとうございました' })).toBeVisible();
      await page.getByRole('button', { name: '回答を見る' }).click();
      await expect(main.getByText('Excel')).toBeVisible();
      await expect(page.getByRole('button', { name: /直す/ })).toHaveCount(0);
      expect(TOOL.length).toBeGreaterThan(0);
    } finally {
      await server.kill();
    }
  });

  test('サーバーに最初からつながらないときも、画面は開き、警告を出す（回答はブラウザに残る）', async ({ page }) => {
    const server = await startMockServer({
      outDir: OUT,
      survey: readExample('sample.survey.json'),
      mermaidFile: mermaidFileOf(OUT),
    });
    const url = server.url;
    // ページだけを取ってから、サーバーを止める
    const html = await (await fetch(url)).text();
    await server.kill();
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: html }));
    await page.goto(url);
    await expect(page.getByRole('heading', { name: '業務の進め方についてのヒアリング' })).toBeVisible();
    await expect(page.getByText(/AI につながっていません/)).toBeVisible();
    await page.getByRole('button', { name: 'はじめる' }).click();
    await page.getByRole('radio', { name: /Excel/ }).click();
    await expect(page.getByText(/ブラウザに保存しました/)).toBeVisible();
  });
});

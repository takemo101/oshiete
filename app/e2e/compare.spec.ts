// compare（デザイン比較）を、実際の Chrome で確かめる。
// ① オフライン（file://）：showcase.survey.json の `design`。選ぶ・意見・ピン・ドラッグ・拡大ビューア・リロードで復元・書き出し → 読み込み
// ② html モックの隔離：スクリプトが動かない・外へ通信しない ③ 見た目（広い画面・スマホ幅・ダーク）のスクリーンショット
// ④ AI モード：「別の案を見たい」→ POST /more → スケルトン → SSE survey → カードが増える・notice のトースト・リロードで復元
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { buildApp, readExample, writePage } from './support/app-page';
import { type MockServer, mermaidFileOf, startMockServer } from './support/mock-server';

const OUT = '/tmp/oshiete-web-e2e-compare';
const SHOTS = '/tmp/oshiete-compare-shots';
const TITLE = /申請画面は、どのデザインが良いですか/;
const A = '案 A：一覧';
const B = '案 B：カード';
const C = '案 C：ダークモード';

type Json = Record<string, unknown>;

/** 定義の中の、compare の質問（JSON ファイルから読んだ値の、必要な部分だけの形） */
interface DesignQuestion extends Json {
  options: { id: string; preview: Json[] }[];
}

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  buildApp(OUT);
});

/** showcase の compare の質問（`design`）だけを持つ定義。`edit` で、その質問を書き換えられる */
function designSurvey(id: string, edit: (question: DesignQuestion) => void = () => {}): Json {
  const survey = readExample('showcase.survey.json') as { sections: { questions: DesignQuestion[] }[] } & Json;
  const design = survey.sections.flatMap((s) => s.questions).find((q) => q.id === 'design');
  if (!design) throw new Error('showcase に design がありません');
  edit(design);
  return { id, title: 'デザイン比較のテスト', layout: 'question', sections: [{ title: '比較', questions: [design] }] };
}

/** コンソールのエラー・ページの例外を集める（`ignore` に合うものは、想定内） */
function watchErrors(page: Page, ignore?: RegExp): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !ignore?.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** 比較の質問へ（導入 → はじめる → 左の一覧） */
async function openDesign(page: Page) {
  await page.getByRole('button', { name: /^(はじめる|続きから)/ }).click();
  const heading = page.getByRole('heading', { name: TITLE });
  if (!(await heading.isVisible())) {
    const nav = page.getByRole('navigation', { name: '質問の一覧' });
    if (await nav.isVisible()) await nav.getByRole('button', { name: TITLE }).click();
    else {
      await page.getByRole('button', { name: /質問の一覧/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: TITLE }).click();
    }
  }
  await expect(heading).toBeVisible();
}

const card = (page: Page, label: string): Locator => page.locator('.cmp-card', { hasText: label }).first();
const pinMode = (page: Page) => page.locator('.cmp-mode');
const marker = (page: Page, n: number) => page.locator(`.cmp-grid .cmp-pin[data-pin-index="${n - 1}"]`);

/** 要素の中心（画面の座標） */
async function centerOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('要素の大きさを測れません');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function dragBy(page: Page, locator: Locator, dx: number, dy: number) {
  const { x, y } = await centerOf(locator);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

const percentOf = (el: Locator) =>
  el.evaluate((node) => ({
    x: Number.parseFloat((node as HTMLElement).style.left),
    y: Number.parseFloat((node as HTMLElement).style.top),
  }));

test.describe('showcase.survey.json の compare：通しの流れ（file://）', () => {
  test.describe.configure({ mode: 'serial' });
  let url: string;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
  let downloaded = '';

  test.beforeAll(async ({ browser }) => {
    url = writePage(OUT, 'showcase', readExample('showcase.survey.json'));
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    page = await context.newPage();
    errors = watchErrors(page);
  });
  test.afterAll(async () => {
    await context.close();
  });

  test('3 案が並ぶ：選択は勝手にされず、html は sandbox の iframe、mermaid は図になる', async () => {
    await page.goto(url);
    await openDesign(page);
    await expect(page.getByRole('radio')).toHaveCount(3);
    for (const radio of await page.getByRole('radio').all())
      await expect(radio).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('例として付けた、おすすめの表示です')).toBeVisible();
    await expect(card(page, B).getByText('★ おすすめ')).toHaveCount(0); // おすすめは「一覧」（list）
    await expect(card(page, A).getByText('★ おすすめ')).toBeVisible();

    const iframes = page.locator('iframe');
    await expect(iframes).toHaveCount(2);
    for (const f of await iframes.all()) {
      expect(await f.getAttribute('sandbox')).toBe('');
      expect(await f.getAttribute('srcdoc')).toContain(
        "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:",
      );
      expect(await f.evaluate((el) => (el as HTMLIFrameElement).contentDocument)).toBeNull(); // 隔離：親から、中は読めない
    }
    await expect(page.frameLocator('iframe').first().getByText('申請一覧')).toBeVisible();
    await expect(card(page, A).locator('.cmp-diagram[data-state="done"] svg')).toBeVisible();
    await expect(card(page, C).locator('img.cmp-img')).toBeVisible();
    await expect(card(page, C).locator('.cmp-code')).toContainText('--accent');
    await page.screenshot({ path: path.join(SHOTS, 'wide-light.png') });
  });

  test('選ぶ：数字キー・ヘッダ。プレビューを押しても選ばれない。自動では次へ進まない', async () => {
    await page.keyboard.press('2');
    await expect(page.getByRole('radio', { name: new RegExp(B) })).toHaveAttribute('aria-checked', 'true');
    await expect(card(page, B)).toContainText('✓ 選択中');
    await card(page, C).locator('.cmp-hit-zoom').click(); // プレビューを押すと、拡大ビューアが開く（案は、選ばれない）
    const viewer = page.getByRole('dialog', { name: new RegExp(`${C}・画像の拡大表示`) });
    await expect(viewer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(page.getByRole('radio', { name: new RegExp(B) })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radio', { name: new RegExp(A) }).click();
    await expect(page.getByRole('radio', { name: new RegExp(A) })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('radio', { name: new RegExp(B) })).toHaveAttribute('aria-checked', 'false');
    await page.waitForTimeout(700); // 自動で次へ進む時間（350ms）を、過ぎても
    await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
    // 左の一覧：回答済みの印
    await expect(
      page.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: TITLE }),
    ).toContainText('回答済み');
  });

  test('案ごとの意見：選ばない案（B）にも、書ける', async () => {
    const toggle = card(page, B).getByRole('button', { name: '＋ この案への意見（選ばない案でも、書いておけます）' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await card(page, B)
      .getByRole('textbox', { name: /への意見/ })
      .fill('カードは、写真があると映える');
    await expect(card(page, B).getByRole('textbox', { name: /への意見/ })).toHaveValue('カードは、写真があると映える');
  });

  test('ピン：C キーで入り切り → 押した位置に立つ → Enter で確定。ドラッグで動く。一覧から光る', async () => {
    await page.getByRole('heading', { name: TITLE }).click(); // 入力欄の外へ（入力中は、C キーは文字になる）
    await page.keyboard.press('c');
    await expect(pinMode(page)).toHaveAttribute('aria-pressed', 'true');

    // 案 A のモック（iframe の上に、透明の受け皿が重なる）
    const hit = page.getByRole('button', { name: `${A}・モックアップにピンを付ける` });
    await expect(hit).toBeVisible();
    const box = await hit.boundingBox();
    if (!box) throw new Error('受け皿の大きさを測れません');
    await hit.click({ position: { x: box.width * 0.25, y: box.height * 0.5 } });
    const editor = page.getByRole('textbox', { name: 'ピン 1 のコメント' });
    await expect(editor).toBeFocused();
    await editor.fill('件名の列が狭い');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('金額が見づらい');
    await expect(editor).toHaveValue('件名の列が狭い\n金額が見づらい');
    await page.keyboard.press('Enter');
    await expect(editor).toHaveCount(0);
    await expect(marker(page, 1)).toHaveText('1');
    const first = await percentOf(marker(page, 1));
    expect(first.x).toBeGreaterThan(20);
    expect(first.x).toBeLessThan(30);
    expect(first.y).toBeGreaterThan(45);
    expect(first.y).toBeLessThan(55);

    // 案 C の画像に、2 つ目。Esc は取り消し・空は捨てる
    const image = page.getByRole('button', { name: `${C}・画像にピンを付ける` });
    await image.click({ position: { x: 30, y: 20 } });
    await page.getByRole('textbox', { name: 'ピン 2 のコメント' }).fill('捨てる');
    await page.keyboard.press('Escape');
    await expect(marker(page, 2)).toHaveCount(0);
    await image.click({ position: { x: 30, y: 20 } });
    await page.keyboard.press('Enter'); // 空のまま
    await expect(marker(page, 2)).toHaveCount(0);
    await image.click({ position: { x: 40, y: 30 } });
    await page.getByRole('textbox', { name: 'ピン 2 のコメント' }).fill('色が好き');
    await page.keyboard.press('Enter');
    await expect(marker(page, 2)).toHaveText('2');

    // プレビューを押しても、案は選ばれない。モードを終える（Esc）
    await page.keyboard.press('Escape');
    await expect(pinMode(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('radio', { name: new RegExp(A) })).toHaveAttribute('aria-checked', 'true');

    // ドラッグ（編集は開かない）
    const before = await percentOf(marker(page, 1));
    await dragBy(page, marker(page, 1), 50, 30);
    const after = await percentOf(marker(page, 1));
    expect(after.x).toBeGreaterThan(before.x + 5);
    expect(after.y).toBeGreaterThan(before.y + 5);
    await expect(page.getByRole('textbox', { name: /のコメント/ })).toHaveCount(0);

    // 押すと編集・削除
    await marker(page, 2).click();
    const edit = page.getByRole('textbox', { name: 'ピン 2 のコメント' });
    await expect(edit).toHaveValue('色が好き');
    await edit.fill('色がきれい');
    await page.keyboard.press('Enter');

    // 一覧：#n・呼び名・本文。押すと、対応するピンが光る
    const list = page.getByRole('region', { name: /ピン付きコメント/ });
    await expect(list.getByRole('button')).toHaveCount(2);
    await expect(list.getByRole('button').nth(0)).toContainText(`#1${A}・モックアップ`);
    await expect(list.getByRole('button').nth(1)).toContainText(`#2${C}・画像色がきれい位置へ`);
    await list.getByRole('button').nth(1).getByText('色がきれい').click();
    await expect(marker(page, 2)).toHaveAttribute('data-hot', '');
    await expect(marker(page, 1)).not.toHaveAttribute('data-hot', '');
    await expect(card(page, A)).toContainText('ピン 1 件');
  });

  test('リロード：選択・意見・ピンが、そのまま復元される', async () => {
    await page.reload();
    await openDesign(page);
    await expect(page.getByRole('radio', { name: new RegExp(A) })).toHaveAttribute('aria-checked', 'true');
    await expect(card(page, B).getByRole('textbox', { name: /への意見/ })).toHaveValue('カードは、写真があると映える');
    await expect(card(page, B).getByRole('textbox', { name: /への意見/ })).toBeVisible(); // 入っていれば、最初から開く
    await expect(page.locator('.cmp-grid .cmp-pin')).toHaveCount(2);
    await expect(page.getByRole('region', { name: /ピン付きコメント/ })).toContainText('件名の列が狭い');
  });

  test('「わからない」を押しても、意見とピンは残る', async () => {
    await page.locator('.passes [data-pass="unknown"]').click();
    await expect(page.locator('.cmp-grid .cmp-pin')).toHaveCount(2);
    await expect(card(page, B).getByRole('textbox', { name: /への意見/ })).toHaveValue('カードは、写真があると映える');
    await expect(
      page.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: TITLE }),
    ).toContainText('わからない');
    await page.locator('.passes [data-pass="unknown"]').click(); // 外す
    await expect(
      page.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: TITLE }),
    ).toContainText('回答済み');
  });

  test('拡大ビューア：ズーム（ホイール・キー）・パン・ピンを立てる → 閉じるとカードに反映', async () => {
    await card(page, C)
      .getByRole('button', { name: `${C}・画像を拡大` })
      .click();
    const dialog = page.getByRole('dialog', { name: new RegExp(`${C}・画像の拡大表示`) });
    await expect(dialog).toBeVisible();
    const zoom = dialog.locator('.cmp-vzoom');
    const stage = dialog.locator('.cmp-stage');
    const percent = async () => Number.parseInt((await zoom.textContent()) ?? '0', 10);
    await expect(zoom).not.toHaveText('100%'); // 開くと、窓に合わせて、全体が収まる大きさになる
    const fit = await percent();
    expect(fit).toBeGreaterThan(100); // 小さい画像は、窓に合わせて大きくなる
    await page.screenshot({ path: path.join(SHOTS, 'viewer-light.png') });

    // ホイールで拡大・縮小（カーソルの下の点が動かない）
    const vp = await centerOf(dialog.getByRole('application'));
    await page.mouse.move(vp.x, vp.y);
    await page.mouse.wheel(0, -300);
    await expect.poll(percent).toBeGreaterThan(fit);
    // 1 回のホイールは ±300 までに抑える：2 回回して、全体表示より小さくする
    await page.mouse.wheel(0, 300);
    await page.mouse.wheel(0, 300);
    await expect.poll(percent).toBeLessThan(fit);
    await page.keyboard.press('0'); // 全体を表示
    await expect.poll(percent).toBe(fit);
    await page.keyboard.press('+');
    await expect.poll(percent).toBeGreaterThan(fit);
    await page.keyboard.press('-');
    await expect.poll(percent).toBe(fit);
    await dialog.getByRole('button', { name: '大きくする' }).click();
    await dialog.getByRole('button', { name: '大きくする' }).click();
    await expect.poll(percent).toBeGreaterThan(fit * 1.4);

    // ドラッグでパン
    const before = await stage.boundingBox();
    const area = await centerOf(dialog.getByRole('application'));
    await page.mouse.move(area.x, area.y);
    await page.mouse.down();
    await page.mouse.move(area.x - 80, area.y - 40, { steps: 5 });
    await page.mouse.up();
    const after = await stage.boundingBox();
    expect(after && before && Math.round(before.x - after.x)).toBeGreaterThan(60);
    await page.keyboard.press('0');

    // ここでも、ピン：ビューアの中の「コメントを付ける」（C キー）→ 押した位置に立つ。Esc は、入力だけを取り消す
    await page.keyboard.press('c');
    await expect(dialog.getByRole('button', { name: /コメントを付ける/ })).toHaveAttribute('aria-pressed', 'true');
    const s = await centerOf(stage);
    await page.mouse.click(s.box.x + s.box.width * 0.75, s.box.y + s.box.height * 0.25);
    const editor = dialog.getByRole('textbox', { name: 'ピン 3 のコメント' });
    await expect(editor).toBeFocused();
    await editor.fill('取り消す');
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(dialog).toBeVisible(); // ビューアは、閉じない
    await page.mouse.click(s.box.x + s.box.width * 0.75, s.box.y + s.box.height * 0.25);
    await dialog.getByRole('textbox', { name: 'ピン 3 のコメント' }).fill('拡大して見えた線');
    await page.keyboard.press('Enter');
    await expect(dialog.locator('.cmp-pin[data-pin-index="2"]')).toHaveText('3');
    const inViewer = await percentOf(dialog.locator('.cmp-pin[data-pin-index="2"]'));
    expect(Math.abs(inViewer.x - 75)).toBeLessThan(2);
    expect(Math.abs(inViewer.y - 25)).toBeLessThan(2);
    await page.screenshot({ path: path.join(SHOTS, 'viewer-pin-light.png') });

    // Esc でビューアを閉じる（ピンは、同じ pins に入っていて、カードに出る）
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(marker(page, 3)).toHaveText('3');
    const inCard = await percentOf(marker(page, 3));
    expect(inCard).toEqual(inViewer); // 同じ位置（%）
    await expect(page.getByRole('region', { name: /ピン付きコメント/ })).toContainText('拡大して見えた線');
  });

  test('書き出した .answers.md に、案ごとの意見とピンが読める形で入る', async () => {
    await page.getByRole('button', { name: /メニュー/ }).click();
    await page.getByRole('menuitem', { name: '途中保存して書き出す' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '回答ファイル（.md）' }).click(),
    ]);
    const file = path.join(OUT, 'showcase.answers.md');
    await download.saveAs(file);
    downloaded = fs.readFileSync(file, 'utf8');
    expect(downloaded).toContain('- [x] **案 A：一覧**');
    expect(downloaded).toContain('  - 意見：カードは、写真があると映える');
    expect(downloaded).toContain('**ピン付きコメント**');
    expect(downloaded).toMatch(
      /1\. 【案 A：一覧・モックアップ（左から [\d.]+%・上から [\d.]+%）】件名の列が狭い 金額が見づらい/,
    );
    expect(downloaded).toMatch(/2\. 【案 C：ダークモード・画像（左から [\d.]+%・上から [\d.]+%）】色がきれい/);
    expect(downloaded).toMatch(/3\. 【案 C：ダークモード・画像（左から 75%・上から 25%）】拡大して見えた線/);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });

  test('「ファイルから読み込む」で、別の端末のように、選択・意見・ピンが復元される', async ({ browser }) => {
    const fresh = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const other = await fresh.newPage();
    const otherErrors = watchErrors(other);
    await other.goto(url);
    await other.getByTestId('answers-file').setInputFiles(path.join(OUT, 'showcase.answers.md'));
    await expect(other.getByRole('heading', { name: '回答の確認' })).toBeVisible();
    await other.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: TITLE }).click();
    await expect(other.getByRole('radio', { name: new RegExp(A) })).toHaveAttribute('aria-checked', 'true');
    await expect(card(other, B).getByRole('textbox', { name: /への意見/ })).toHaveValue('カードは、写真があると映える');
    await expect(other.locator('.cmp-grid .cmp-pin')).toHaveCount(3);
    await expect(other.getByRole('region', { name: /ピン付きコメント/ })).toContainText('件名の列が狭い');
    expect(otherErrors).toEqual([]);
    await fresh.close();
  });

  test('確認画面：選んだ案の名前が出る', async () => {
    await page.getByRole('navigation', { name: '質問の一覧' }).getByRole('button', { name: '回答の確認' }).click();
    await expect(page.locator('.rv-item', { hasText: TITLE }).locator('.rv-a')).toContainText(A);
  });
});

test.describe('html モックの隔離', () => {
  test('スクリプトは動かず、外へ通信せず、リンク・フォームも効かない', async ({ browser }) => {
    const hits: string[] = [];
    const outside = http.createServer((req, res) => {
      hits.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<p>外のページ</p>');
    });
    await new Promise<void>((resolve) => outside.listen(0, '127.0.0.1', resolve));
    const port = (outside.address() as AddressInfo).port;
    const survey = designSurvey('compare-script', (design) => {
      const mock = design.options[0];
      if (!mock) throw new Error('案がありません');
      mock.preview[0] = {
        type: 'html',
        height: 200,
        content: `<div id="x">モック</div>
<script>document.getElementById('x').textContent = 'スクリプトが動いた'; try { window.parent.document.title = 'pwned' } catch (e) {}</script>
<img src="x" onerror="document.getElementById('x').textContent = 'onerror が動いた'">
<img src="http://127.0.0.1:${port}/leak.png">
<a id="link" href="http://127.0.0.1:${port}/clicked" style="display:block;padding:12px">リンク</a>
<form action="http://127.0.0.1:${port}/form"><button id="send">送信</button></form>
<meta http-equiv="refresh" content="0;url=http://127.0.0.1:${port}/refresh">`,
      };
    });
    const context = await browser.newContext();
    const page = await context.newPage();
    // sandbox・CSP が、スクリプト・画像・リダイレクトなどを止めたときの、ブラウザの記録は、想定内
    const errors = watchErrors(page, /sandbox|Content Security Policy|Not allowed to load local resource/);
    await page.goto(writePage(OUT, 'script', survey));
    await openDesign(page);
    const mock = page.frameLocator('iframe').first();
    await expect(mock.locator('#x')).toHaveText('モック');
    // 画面では、プレビューの上に「拡大」の受け皿が重なるので、中の要素へ、直接、押しを送る（sandbox が、止めるか）
    await mock.locator('#link').dispatchEvent('click');
    await mock.locator('#send').dispatchEvent('click');
    await page.waitForTimeout(700);
    await expect(mock.locator('#x')).toHaveText('モック');
    expect(await page.title()).toBe('デザイン比較のテスト');
    expect(hits).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();
    await new Promise<void>((resolve) => outside.close(() => resolve()));
  });
});

test.describe('見た目：広い画面・スマホ幅・ダーク', () => {
  const LOOKS = [
    { name: 'wide-1440', width: 1440, height: 1000, scheme: 'light' as const, columns: 3 },
    { name: 'wide-1100', width: 1100, height: 900, scheme: 'light' as const, columns: 2 },
    { name: 'dark-wide', width: 1440, height: 1000, scheme: 'dark' as const, columns: 3 },
    { name: 'mobile-light', width: 390, height: 844, scheme: 'light' as const, columns: 1 },
    { name: 'mobile-dark', width: 390, height: 844, scheme: 'dark' as const, columns: 1 },
  ];
  for (const looks of LOOKS) {
    test(`${looks.name}（${looks.width}px・${looks.scheme}）：崩れない。列数は ${looks.columns}`, async ({
      browser,
    }) => {
      const url = writePage(OUT, `looks-${looks.name}`, readExample('showcase.survey.json'));
      const context = await browser.newContext({
        viewport: { width: looks.width, height: looks.height },
        colorScheme: looks.scheme,
        hasTouch: looks.width < 500,
      });
      const page = await context.newPage();
      const errors = watchErrors(page);
      await page.goto(url);
      await openDesign(page);
      await expect(card(page, C).locator('img.cmp-img')).toBeVisible();
      await expect(card(page, A).locator('.cmp-diagram[data-state="done"] svg')).toBeVisible();
      await page.getByRole('radio', { name: new RegExp(B) }).click();
      await card(page, A)
        .getByRole('button', { name: /この案への意見/ })
        .click();
      await card(page, A)
        .getByRole('textbox', { name: /への意見/ })
        .fill('意見のサンプルです');
      await pinMode(page).click();
      const hit = page.getByRole('button', { name: `${A}・モックアップにピンを付ける` });
      await hit.click({ position: { x: 60, y: 40 } });
      await page.getByRole('textbox', { name: 'ピン 1 のコメント' }).fill('ここが気になります');
      await page.screenshot({ path: path.join(SHOTS, `${looks.name}-editor.png`) });
      await page.keyboard.press('Enter');
      await pinMode(page).click();
      await page.screenshot({ path: path.join(SHOTS, `${looks.name}.png`), fullPage: true });
      expect(await noHorizontalScroll(page)).toBe(true);
      const columns = await page
        .locator('.cmp-grid')
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      expect(columns).toBe(looks.columns);
      expect(errors).toEqual([]);
      await context.close();
    });
  }
});

/* ---------- AI モード：「別の案を見たい」（モックサーバーは、e2e/support/mock-server.ts） ---------- */

test.describe('AI モード：別の案を見たい', () => {
  test.describe.configure({ mode: 'serial' });
  let server: MockServer;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];

  test.beforeAll(async ({ browser }) => {
    server = await startMockServer({
      outDir: OUT,
      survey: designSurvey('compare-live'),
      mermaidFile: mermaidFileOf(OUT),
    });
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    page = await context.newPage();
    errors = watchErrors(page, /ERR_CONNECTION|Failed to load resource|EventSource/);
  });
  test.afterAll(async () => {
    await context.close();
    await server.kill();
  });

  test('「別の案を見たい」は、AI モードだけ。指示（1000 字まで）と数（1〜3）を送ると、POST /more → スケルトン', async () => {
    await page.goto(server.url);
    await openDesign(page);
    await page.getByRole('radio', { name: new RegExp(A) }).click();
    await page.keyboard.press('c');
    await page.getByRole('button', { name: `${C}・画像にピンを付ける` }).click({ position: { x: 40, y: 30 } });
    await page.getByRole('textbox', { name: 'ピン 1 のコメント' }).fill('残るはずのピン');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');

    await expect(page.getByRole('heading', { name: '別の案を見たい' })).toBeVisible();
    const prompt = page.getByPlaceholder('例）もっとシンプルに');
    await expect(prompt).toHaveAttribute('maxlength', '1000');
    await prompt.fill('もっとシンプルに');
    await page.getByRole('combobox', { name: '案の数' }).selectOption('2');
    await page.getByRole('button', { name: '別の案を作ってもらう' }).click();

    await expect.poll(() => server.moreRequests).toHaveLength(1);
    expect(server.moreRequests[0]).toMatchObject({ question: 'design', count: 2, prompt: 'もっとシンプルに' });
    await expect(page.locator('.cmp-skel')).toHaveCount(2);
    await expect(page.getByText(/AI が、2 案を作っています/)).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, 'live-skeleton.png'), fullPage: true });
  });

  test('リロードしても、スケルトンが復元される（回答も残る）', async () => {
    await page.reload();
    await openDesign(page);
    await expect(page.locator('.cmp-skel')).toHaveCount(2);
    await expect(page.getByRole('radio', { name: new RegExp(A) })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.cmp-grid .cmp-pin')).toHaveCount(1);
  });

  test('AI が案を足すと（SSE survey）、カードが増える。選択・ピン・スクロール位置は、そのまま。notice のトースト', async () => {
    const more = page.getByRole('heading', { name: '別の案を見たい' });
    await more.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const loaded: string[] = []; // この後に（再）読み込みされた、プレビューの枠
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) loaded.push(frame.url());
    });
    server.addOptions(
      'design',
      [
        {
          id: 'simple',
          label: '案 D：シンプル',
          description: 'もっとシンプルにした案',
          preview: [
            {
              type: 'html',
              height: 200,
              content: '<div style="padding:16px;font:14px system-ui">申請一覧（シンプル）</div>',
            },
          ],
        },
      ],
      'ご希望は 2 案でしたが、作れたのは 1 案でした',
    );
    await expect(page.getByRole('radio')).toHaveCount(4);
    await expect(page.locator('.cmp-skel')).toHaveCount(0);
    await expect(page.getByText('ご希望は 2 案でしたが、作れたのは 1 案でした')).toBeVisible();
    await expect(page.getByRole('radio', { name: new RegExp(A) })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.cmp-grid .cmp-pin')).toHaveCount(1);
    // 先頭へ戻されたり、飛んだりしない（新しい案の行の高さの分だけは、ずれうる）
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThan(120);
    expect(scrollBefore).toBeGreaterThan(300);
    await expect(more).toBeInViewport();
    await expect(card(page, '案 D：シンプル').locator('iframe')).toHaveAttribute('sandbox', '');
    await expect(card(page, '案 D：シンプル').frameLocator('iframe').getByText('申請一覧（シンプル）')).toBeVisible();
    await expect(card(page, A).frameLocator('iframe').getByText('申請一覧')).toBeVisible();
    expect(loaded).toHaveLength(1); // 新しい案の 1 つだけ。既存のカードのモックは、読み込み直されない
    await expect(page.locator('.cmp-card.is-entering')).toHaveCount(1);
    await card(page, A).scrollIntoViewIfNeeded();
    await page.waitForTimeout(700); // 登場のアニメーションが、終わってから
    await page.screenshot({ path: path.join(SHOTS, 'live-added.png') });
    expect(errors).toEqual([]);
  });
});

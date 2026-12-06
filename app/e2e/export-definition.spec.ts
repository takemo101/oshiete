// 定義の書き出し：オフラインの単体 HTML（file://）の「⋯」メニューから、定義（.json）をダウンロードする。
// 書き出した JSON は、HTML に埋め込まれた定義と同じ（お客様向け：intent なし）で、そのまま `check`・`build` に渡せる形。
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { parseSurvey, stripForCustomer } from '../src/shared';
import { buildApp, readExample, writePage } from './support/app-page';

const OUT = '/tmp/oshiete-web-e2e-export-definition';

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
});

test('メニュー →「アンケートの定義（.json）を書き出す」：<id>.survey.json が落ち、同じ id で、intent を含まない', async ({
  page,
}) => {
  const source = readExample('sample.survey.json');
  expect(JSON.stringify(source)).toContain('"intent"'); // 元の定義には、intent がある
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(writePage(OUT, 'sample', source));

  await page.getByRole('button', { name: 'メニュー' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'アンケートの定義（.json）を書き出す' }).click(),
  ]);

  expect(download.suggestedFilename()).toBe(`${String(source.id)}.survey.json`);
  const file = await download.path();
  const text = fs.readFileSync(file, 'utf8');
  expect(text.endsWith('\n')).toBe(true);
  expect(text).toContain('\n  "id"'); // 2 スペースで整える
  const written: unknown = JSON.parse(text);

  expect(written).toEqual(stripForCustomer(source)); // 画面の定義そのもの
  expect(JSON.stringify(written)).not.toContain('"intent"');
  expect(JSON.stringify(written)).not.toContain('"purpose"');
  expect(parseSurvey(written)).toMatchObject({ ok: true, value: { survey: { id: source.id } } }); // `check` と同じ検査
  expect(errors).toEqual([]);
});

test('回答の途中でも、同じ定義を書き出せる（回答は含まない）', async ({ page }) => {
  const source = readExample('sample.survey.json');
  await page.goto(writePage(OUT, 'sample-again', source));
  await page.getByRole('button', { name: 'はじめる' }).click();
  await page.getByRole('radio', { name: /Excel/ }).click();

  await page.getByRole('button', { name: 'メニュー' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'アンケートの定義（.json）を書き出す' }).click(),
  ]);
  const written: unknown = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  expect(written).toEqual(stripForCustomer(source)); // 回答は、含まない
});

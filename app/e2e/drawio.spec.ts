// ```drawio（draw.io の図）を、実際の Chrome（file://）で確かめる。
// 業務フロー（スイムレーン）とシーケンス図が、SVG になる → 列の真ん中 → 「拡大表示」で開く（窓の真ん中・ホイール・Esc）→ 外へ通信しない・スクリプトが動かない
// → ダークでも文字・線が読める（外観を切り替えると、描き直す）→ 圧縮された <mxfile>・複数ページ → 壊れた XML は理由とソースを文字で → compare の markdown ブロック
import fs from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { buildApp, writePage } from './support/app-page';
import { compress, drawioBlock, FLOWCHART, SEQUENCE, SWIMLANE } from './support/drawio-samples';

const OUT = '/tmp/oshiete-web-e2e-drawio';

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  buildApp(OUT);
});

type Json = Record<string, unknown>;

/** 1 問目（info）の説明に Markdown を置く、2 問だけの定義 */
const surveyWith = (id: string, description: string): Json => ({
  id,
  title: 'draw.io の図のテスト',
  layout: 'question',
  sections: [
    {
      title: '図',
      questions: [
        { id: 'flow', type: 'info', title: '業務の流れ', description },
        { id: 'memo', type: 'text', title: '感想' },
      ],
    },
  ],
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** ページが出す通信（file: の画面自身・data:・about: を除く） */
function watchRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (!/^(file|data|about|blob):/.test(r.url())) urls.push(r.url());
  });
  return urls;
}

async function open(page: Page, name: string, description: string): Promise<void> {
  await page.goto(writePage(OUT, name, surveyWith(name, description)));
  await page.getByRole('button', { name: /^(はじめる|続きから)/ }).click();
}

const box = async (el: Locator) => {
  const b = await el.boundingBox();
  if (!b) throw new Error('要素が見えません');
  return b;
};
const centerX = (b: { x: number; width: number }): number => b.x + b.width / 2;
const done = (page: Page): Locator => page.locator('.md-drawio[data-state="done"]');
const svgTexts = (svg: Locator): Promise<string[]> => svg.locator('text').allTextContents();

test.describe('描画', () => {
  test('業務フロー（スイムレーン）とシーケンス図が、SVG になる：列の真ん中・「拡大表示」ボタン・文字は文字・スクリプトも外部の資源もない', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const requests = watchRequests(page);
    await open(
      page,
      'render',
      `前の文です。\n\n${drawioBlock(SWIMLANE)}\n\n間の文です。\n\n${drawioBlock(SEQUENCE)}\n\n後ろの文です。`,
    );
    await expect(done(page)).toHaveCount(2);
    const [flow, sequence] = [done(page).nth(0).locator('svg.dx-svg'), done(page).nth(1).locator('svg.dx-svg')];
    for (const svg of [flow, sequence]) {
      await expect(svg).toBeVisible();
      await expect(svg).toHaveAttribute('role', 'img');
    }
    expect(await svgTexts(flow)).toEqual(
      expect.arrayContaining(['営業', '経理', '倉庫', '顧客の承認', 'はい', 'いいえ', '出荷完了']),
    );
    expect(await svgTexts(sequence)).toEqual(
      expect.arrayContaining(['ブラウザ', 'API サーバー', '注文を送信する', 'alt']),
    );
    // 図は、列の真ん中（右上に、いつも見える「拡大表示」ボタン）
    const column = await box(page.locator('.md', { has: page.locator('.md-drawio') }).first());
    for (const figure of [done(page).nth(0), done(page).nth(1)]) {
      const svgBox = await box(figure.locator('svg.dx-svg'));
      expect(Math.abs(centerX(svgBox) - centerX(await box(figure)))).toBeLessThanOrEqual(2);
      const button = figure.getByRole('button', { name: '拡大表示：図' });
      await expect(button).toBeVisible();
      await expect(button).toContainText('拡大表示');
      expect((await box(figure)).width).toBeLessThanOrEqual(column.width + 1);
    }
    // 無害：要素は、図形・線・文字だけ
    expect(
      await page
        .locator('.md-drawio svg')
        .evaluateAll((all) =>
          all.flatMap((s) =>
            [...s.querySelectorAll('script, foreignObject, image, style, a, use, [href], [style]')].map(
              (e) => e.localName,
            ),
          ),
        ),
    ).toEqual([]);
    // 矢印は、多角形（`url(#…)` を使わない）。図の中に、id もない
    expect(await flow.locator('polygon').count()).toBeGreaterThan(8);
    expect(await page.locator('.md-drawio svg [id]').count()).toBe(0);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('drawio を使わない定義は、描画の本体を実行しない（図がなければ、何も出ない）', async ({ page }) => {
    await open(page, 'none', '図のない説明です。\n\n```ts\nconst a = 1;\n```');
    await expect(page.locator('.md-drawio')).toHaveCount(0);
    await expect(page.getByText('図のない説明です。')).toBeVisible();
  });

  test('`<mxfile>` で包んだ形・圧縮された形（DecompressionStream）・複数ページ（最初のページだけ・注記つき）', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const compressed = `<mxfile host="app.diagrams.net"><diagram id="p1" name="ページ1">${compress(FLOWCHART)}</diagram><diagram id="p2" name="ページ2">${compress(SEQUENCE)}</diagram></mxfile>`;
    await open(page, 'mxfile', `${drawioBlock(FLOWCHART)}\n\n${drawioBlock(compressed)}`);
    await expect(done(page)).toHaveCount(2);
    for (const i of [0, 1]) {
      expect(await svgTexts(done(page).nth(i).locator('svg'))).toEqual(
        expect.arrayContaining(['開始', '金額は', '10万円以上？', 'いいえ', '承認済み', '注文DB']),
      );
    }
    await expect(done(page).nth(0).locator('.md-drawio-note')).toHaveCount(0);
    await expect(done(page).nth(1).locator('.md-drawio-note')).toContainText('ページが 2 つあります');
    expect(errors).toEqual([]);
  });

  test('描けない図（壊れた XML・上限超え）は、理由とソースを文字で見せる。ほかの図は、描かれる', async ({ page }) => {
    const errors = watchErrors(page);
    const broken = '<mxGraphModel><root><mxCell id="0"/>';
    const huge = `<mxGraphModel><root><mxCell id="x" value="${'a'.repeat(500_001)}"/></root></mxGraphModel>`;
    await open(page, 'failed', `${drawioBlock(broken)}\n\n${drawioBlock(FLOWCHART)}\n\n${drawioBlock(huge)}`);
    await expect(page.locator('.md-drawio[data-state="failed"]')).toHaveCount(2);
    await expect(done(page)).toHaveCount(1);
    const [first, second] = [
      page.locator('.md-drawio[data-state="failed"]').nth(0),
      page.locator('.md-drawio[data-state="failed"]').nth(1),
    ];
    await expect(first.locator('.md-drawio-reason')).toContainText('XML を読めません');
    await expect(first.locator('pre code')).toHaveText(broken);
    await expect(second.locator('.md-drawio-reason')).toContainText('大きすぎます');
    expect((await second.locator('pre code').textContent())?.length).toBeLessThan(3100); // ソースは、途中まで
    await expect(first.getByRole('button', { name: /拡大表示/ })).toHaveCount(0);
    // 描けなかった図は、図のように見えない（SVG がない）
    await expect(first.locator('svg')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('悪意のある XML：スクリプト・onerror・javascript:・外部の画像・スタイルの注入は、動かない・要素にならない・通信しない。図は、描かれる', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const requests = watchRequests(page);
    page.on('dialog', (d) => {
      errors.push(`dialog: ${d.message()}`);
      void d.dismiss();
    });
    const label =
      '&lt;img src=&quot;https://evil.example/x.png&quot; onerror=&quot;window.__pwned=1&quot;&gt;&lt;script&gt;window.__pwned=2&lt;/script&gt;&lt;a href=&quot;javascript:window.__pwned=3&quot;&gt;リンク&lt;/a&gt;安全';
    const evil = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="${label}" style="html=1;fillColor=url(https://evil.example/f);strokeColor=red&quot; onload=&quot;window.__pwned=4;image=https://evil.example/i.png;shape=image;link=javascript:window.__pwned=5" vertex="1" parent="1"><mxGeometry x="10" y="10" width="160" height="60" as="geometry"/></mxCell>
<mxCell id="b" value="&lt;svg onload=window.__pwned=6&gt;" style="html=1;fontColor=rgb(1,2,3);" vertex="1" parent="1"><mxGeometry x="240" y="10" width="100" height="60" as="geometry"/></mxCell>
<mxCell id="e" edge="1" parent="1" source="a" target="b" style="endArrow=url(#x);strokeColor=var(--x)"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;
    await open(page, 'evil', drawioBlock(evil));
    await expect(done(page)).toHaveCount(1);
    const svg = done(page).locator('svg.dx-svg');
    expect(await svgTexts(svg)).toContain('リンク安全');
    await expect(done(page).locator('.md-drawio-note')).toContainText('使えない色の指定は、無視しました');
    expect(await page.evaluate(() => Reflect.get(window, '__pwned'))).toBeUndefined();
    const attributes = await svg.evaluate((s) =>
      [s, ...s.querySelectorAll('*')].flatMap((e) =>
        [...e.attributes].map((a) => `${e.localName}[${a.name}]=${a.value}`),
      ),
    );
    expect(
      attributes.filter(
        (a) => /^[a-z]+\[(on|style|href|xlink)/i.test(a) || /evil|javascript|__pwned|url\(|var\(--x/.test(a),
      ),
    ).toEqual([]);
    expect(await svg.locator('script, image, foreignObject, a').count()).toBe(0);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  });
});

test.describe('拡大表示', () => {
  const dialog = (page: Page) => page.getByRole('dialog', { name: '拡大表示' });
  const stage = (page: Page) => dialog(page).getByTestId('zoom-stage');
  const percent = async (page: Page) =>
    Number.parseInt((await dialog(page).locator('.zv-pct').textContent()) ?? '0', 10);

  test('「拡大表示」で開く：初期表示は窓の真ん中（全体に合わせる）・矢印も文字も残る・ホイールで拡大・ダブルクリック・Esc で閉じて、フォーカスが戻る', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await open(page, 'zoom', `${drawioBlock(SWIMLANE)}\n\n${drawioBlock(SEQUENCE)}`);
    await expect(done(page)).toHaveCount(2);
    const figure = done(page).nth(0);
    const polygons = await figure.locator('svg.dx-svg polygon').count();
    const opener = figure.getByRole('button', { name: '拡大表示：図' });
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();

    const view = page.viewportSize();
    if (!view) throw new Error('viewport がありません');
    const first = await box(stage(page));
    expect(Math.abs(centerX(first) - view.width / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(first.y + first.height / 2 - view.height / 2)).toBeLessThanOrEqual(2);
    expect(first.width).toBeGreaterThan(view.width / 2);
    // 拡大表示の中の図：同じ文字・同じ矢印（複製）
    expect(await svgTexts(stage(page))).toContain('顧客の承認');
    expect(await stage(page).locator('polygon').count()).toBe(polygons);
    const fit = await percent(page);

    await page.mouse.move(view.width / 2 + 150, view.height / 2);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => percent(page)).toBeGreaterThan(fit);
    expect((await box(stage(page))).width).toBeGreaterThan(first.width);
    await page.mouse.dblclick(view.width / 2, view.height / 2);
    await expect.poll(() => percent(page)).toBe(fit);

    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(opener).toBeFocused();
    // 本文の図は、そのまま
    await expect(done(page).nth(0).locator('svg.dx-svg polygon')).toHaveCount(polygons);

    // 図を押しても開く（2 つ目の図）
    await done(page).nth(1).locator('svg.dx-svg').click();
    await expect(dialog(page)).toBeVisible();
    expect(await svgTexts(stage(page))).toContain('API サーバー');
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });
});

/** ページの中で、文字と、その地の色のコントラスト比（WCAG）を測る。地は、同じグループの、直前の塗りがある図形。なければ、図の枠の地 */
const contrasts = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('canvas がありません');
    const rgb = (css: string): number[] => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = '#000';
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luminance = ([r, g, b]: number[]): number => {
      const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r ?? 0) + 0.7152 * lin(g ?? 0) + 0.0722 * lin(b ?? 0);
    };
    const ratio = (a: number[], b: number[]): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
    };
    const frame = rgb(getComputedStyle(document.querySelector('.md-drawio') ?? document.body).backgroundColor);
    /** `parent` の子のうち、`before` より前にある、塗りのある図形の、最後のもの */
    const paintedBefore = (parent: Element | null, before: Element | null): Element | undefined => {
      const kids = [...(parent?.children ?? [])];
      const upTo = before ? kids.slice(0, kids.indexOf(before)) : kids;
      return upTo
        .filter((e) => /^(rect|polygon|ellipse|path|circle)$/.test(e.localName) && getComputedStyle(e).fill !== 'none')
        .at(-1);
    };
    const rows: { text: string; ratio: number }[] = [];
    for (const text of document.querySelectorAll('.md-drawio svg text')) {
      const group = text.parentElement;
      const background = paintedBefore(group, text) ?? paintedBefore(group?.parentElement ?? null, group);
      const bg = background ? rgb(getComputedStyle(background).fill) : frame;
      rows.push({ text: text.textContent ?? '', ratio: ratio(rgb(getComputedStyle(text).fill), bg) });
    }
    const stroke = document.querySelector('.md-drawio svg path[stroke-linejoin]');
    return { rows, line: stroke ? ratio(rgb(getComputedStyle(stroke).stroke), frame) : 0 };
  });

test.describe('ダーク', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}：標準の色の図形・線・文字が読める（文字 4.5 以上・線 3 以上）。指定の地（薄い青・緑）の文字も読める`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ colorScheme: scheme });
      const page = await context.newPage();
      await open(
        page,
        `contrast-${scheme}`,
        `${drawioBlock(SWIMLANE)}\n\n${drawioBlock(SEQUENCE)}\n\n${drawioBlock(FLOWCHART)}`,
      );
      await expect(done(page)).toHaveCount(3);
      const { rows, line } = await contrasts(page);
      expect(rows.length).toBeGreaterThan(30);
      expect(rows.filter((r) => r.ratio < 4.5)).toEqual([]);
      expect(line).toBeGreaterThanOrEqual(3);
      await context.close();
    });
  }

  test('外観が変わると、描き直す：`light-dark(a,b)` の色が、その外観の側になる', async ({ page }) => {
    const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="色" style="fillColor=light-dark(#ffeecc,#223344);" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="40" as="geometry"/></mxCell></root></mxGraphModel>`;
    await page.emulateMedia({ colorScheme: 'light' });
    await open(page, 'scheme', drawioBlock(xml));
    const fill = () => done(page).locator('svg rect').first().getAttribute('fill');
    await expect(done(page)).toHaveCount(1);
    expect(await fill()).toBe('#ffeecc');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(fill).toBe('#223344');
  });
});

test.describe('compare の markdown ブロック', () => {
  test('プレビューの markdown ブロックの ```drawio も、図になる（「拡大表示」で開く）', async ({ page }) => {
    const errors = watchErrors(page);
    const design = {
      id: 'design',
      type: 'compare',
      title: '申請の流れは、どちらが分かりやすいですか？',
      options: [
        { id: 'a', label: '案 A：図', preview: [{ type: 'markdown', content: drawioBlock(FLOWCHART) }] },
        { id: 'b', label: '案 B：文章', preview: [{ type: 'markdown', content: '図の代わりに、文章で説明します。' }] },
      ],
    };
    const survey = {
      id: 'drawio-compare',
      title: '比較',
      layout: 'question',
      sections: [{ title: '比較', questions: [design] }],
    };
    await page.goto(writePage(OUT, 'compare', survey));
    await page.getByRole('button', { name: /^(はじめる|続きから)/ }).click();
    await expect(done(page)).toHaveCount(1);
    expect(await svgTexts(done(page).locator('svg.dx-svg'))).toContain('注文DB');
    await done(page).getByRole('button', { name: '拡大表示：図' }).click();
    await expect(page.getByRole('dialog', { name: '拡大表示' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

// 暗い色の変数は、「OS が暗く、ライトを選んでいない」と「ダークを選んだ」の 2 通りに適用する。同じ中身が 2 回になるので、ずれないことを固定する。
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const normalize = (css: string): string =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** `{`〜`}`（入れ子なし）の中身 */
function blockAfter(css: string, selector: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const at = css.indexOf(selector, from);
    if (at < 0) return out;
    const open = css.indexOf('{', at);
    const close = css.indexOf('}', open);
    out.push(normalize(css.slice(open + 1, close)));
    from = close;
  }
}

const SHEETS = {
  'app.css（アンケート）': '../../src/web/styles/app.css',
  'admin.css（管理画面）': '../../src/host-admin/admin.css',
};

describe.each(Object.entries(SHEETS))('%s', (_name, path) => {
  const css = read(path);
  const system = blockAfter(css, ':root:not([data-theme="light"]) {').filter((b) => b.includes('--paper'));
  const forced = blockAfter(css, ':root[data-theme="dark"] {').filter((b) => b.includes('--paper'));

  test('暗い色の変数ブロックが、2 通りとも 1 つずつあり、完全に同一', () => {
    expect(system).toHaveLength(1);
    expect(forced).toHaveLength(1);
    expect(system[0]).toBe(forced[0]);
    expect(system[0]).toContain('--ink: oklch(93% 0.01 265)');
    expect(system[0]).toContain('--accent: oklch(74% 0.12 268)');
  });

  test('OS に従うほうは、media の中。ネイティブの部品の color-scheme も、選びに合わせる', () => {
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{/);
    expect(css).toMatch(/:root\[data-theme="light"\] \{\s*color-scheme: light;\s*\}/);
    expect(css).toMatch(/:root\[data-theme="dark"\] \{\s*color-scheme: dark;\s*\}/);
    expect(css).toMatch(/:root \{\s*color-scheme: light dark;/);
  });

  test('prefers-color-scheme の暗い色は、:root:not([data-theme="light"]) の下だけ（選びを無視する規則がない）', () => {
    const media = [...css.matchAll(/@media \(prefers-color-scheme: dark\) \{([\s\S]*?)\n\s*\}\n/g)].map(
      (m) => m[1] ?? '',
    );
    expect(media.length).toBeGreaterThan(0);
    for (const body of media) expect(body).toContain(':root:not([data-theme="light"])');
  });
});

describe('パスワード・エラーの画面（host/pages.ts）', () => {
  test('同じ 2 通りで、中身が同じ', async () => {
    const { gatePage } = await import('../../src/host/pages');
    const html = gatePage({ id: 'a', title: 'T' }, null);
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
    const media = /@media \(prefers-color-scheme:dark\)\{([\s\S]*?)\}\n/.exec(style)?.[1] ?? '';
    const forced = style.split('\n').find((line) => line.startsWith(':root[data-theme=dark] body')) ?? '';
    expect(media).not.toBe('');
    expect(media.replaceAll(':root:not([data-theme=light])', ':root[data-theme=dark]')).toBe(forced);
    expect(html).toContain('<script src="/theme.js"></script>');
  });
});

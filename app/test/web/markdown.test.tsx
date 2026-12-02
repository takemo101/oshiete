// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Md } from '../../src/web/markdown/Md';
import { isSafeImageSrc, plainText, renderMarkdown } from '../../src/web/markdown/render';
import { useZoom } from '../../src/web/markdown/zoom-store';
import { installBrowserFakes } from './support';

const TAGS = new Set([
  'p',
  'br',
  'strong',
  'em',
  'del',
  'code',
  'pre',
  'a',
  'img',
  'span',
  'ul',
  'ol',
  'li',
  'input',
  'blockquote',
  'hr',
  'h3',
  'h4',
  'h5',
  'h6',
  'div',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
]);

/** 出力に、許可したタグ以外が無く、実行できる属性・URL が無い */
function assertSafe(html: string) {
  const root = document.createElement('div');
  root.innerHTML = html;
  for (const el of root.querySelectorAll('*')) {
    expect(TAGS.has(el.tagName.toLowerCase()), `タグが想定外: ${el.tagName}`).toBe(true);
    for (const attr of Array.from(el.attributes)) {
      expect(attr.name.startsWith('on'), `属性が想定外: ${attr.name}`).toBe(false);
      if (attr.name === 'href') expect(attr.value).toMatch(/^(https?:|mailto:)/i);
      if (attr.name === 'src') expect(isSafeImageSrc(attr.value)).toBe(true);
    }
  }
}

describe('Markdown の描画（marked ＋ DOMPurify）', () => {
  it('生の HTML・on*・javascript:・data:text/html は、タグにならない', () => {
    const attacks = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '<a href="javascript:alert(1)" onclick="x()">x</a>',
      '[x](javascript:alert(1))',
      '[x](  JavaScript:alert(1) )',
      '[x](data:text/html,<script>alert(1)</script>)',
      '![x](data:text/html;base64,PHNjcmlwdD4=)',
      '![x](javascript:alert(1))',
      '![a" onerror="alert(1)](https://example.com/a.png)',
      '`<script>`',
      '```html\n<script>alert(1)</script>\n```',
      '```mermaid\ngraph TD\n"><script>alert(1)</script>\n```',
      '| <b>a</b> | b |\n|---|---|\n| <script> | `x` |',
      '> [!NOTE]\n> <iframe src=x></iframe>',
      '- <svg onload=alert(1)>',
      '# <img src=x onerror=1>',
      '<div style="x"></div>',
    ];
    for (const attack of attacks) {
      for (const inline of [false, true]) {
        const html = renderMarkdown(attack, { inline });
        assertSafe(html);
        expect(html).not.toMatch(/<script/i);
        expect(html).not.toMatch(/<iframe/i);
      }
    }
    expect(renderMarkdown('<b>x</b>', { inline: true })).toBe('&lt;b&gt;x&lt;/b&gt;');
  });

  it('許可しないリンクは、リンクにせず文字だけ。許可しない画像は、出さない', () => {
    expect(renderMarkdown('[x](javascript:alert(1))', { inline: true })).not.toContain('href');
    expect(renderMarkdown('![x](data:text/html,aaa)', { inline: true })).not.toContain('<img');
  });

  it('リンクは、新しいタブで開き、opener を渡さない（http・https・mailto だけ）', () => {
    const a = new DOMParser()
      .parseFromString(renderMarkdown('[docs](https://example.com/a?x=1&y=2)', { inline: true }), 'text/html')
      .querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://example.com/a?x=1&y=2');
    expect(a?.getAttribute('target')).toBe('_blank');
    expect(a?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(renderMarkdown('[m](mailto:a@example.com)', { inline: true })).toContain('href="mailto:a@example.com"');
    expect(renderMarkdown('https://example.com/x を見る', { inline: true })).toContain(
      '<a href="https://example.com/x"',
    );
  });

  it('インライン：太字・斜体・取り消し・コード。ブロックは作らない', () => {
    expect(renderMarkdown('**太字**と*斜体*と~~消す~~と`code`', { inline: true })).toBe(
      '<strong>太字</strong>と<em>斜体</em>と<del>消す</del>と<code>code</code>',
    );
    const html = renderMarkdown('# 見出し\n\n- a\n- b', { inline: true });
    expect(html).not.toMatch(/<(h\d|p|ul|li)\b/);
    expect(renderMarkdown('1 行目\n2 行目', { inline: true })).toBe('1 行目 2 行目');
    expect(renderMarkdown('', { inline: true })).toBe('');
    expect(renderMarkdown(undefined)).toBe('');
  });

  it('見出しは # → h3（h6 まで）。表は寄せ指定つきで、横スクロールの枠に入る', () => {
    const html = renderMarkdown('# a\n## b\n### c\n#### d\n##### e');
    expect(html).toContain('<h3>a</h3>');
    expect(html).toContain('<h6>d</h6>');
    expect(html).toContain('<h6>e</h6>');
    const table = renderMarkdown('| 左 | 中 | 右 |\n|:--|:-:|--:|\n| 1 | 2 | 3 |');
    expect(table).toContain('<div class="md-table-wrap"><table>');
    expect(table).toContain('align="center"');
    expect(table).toContain('align="right"');
  });

  it('箇条書き・番号・入れ子・タスクリスト', () => {
    const html = renderMarkdown('- [x] 済み\n- [ ] これから\n\n1. 一\n2. 二\n   - 入れ子');
    const root = new DOMParser().parseFromString(html, 'text/html');
    expect(root.querySelectorAll('li.md-task').length).toBe(2);
    expect(root.querySelector('li.md-task input')?.hasAttribute('checked')).toBe(true);
    expect(root.querySelectorAll('ol > li ul > li').length).toBe(1);
  });

  it('アラート：> [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]', () => {
    for (const [kind, cls, title] of [
      ['NOTE', 'note', 'ノート'],
      ['TIP', 'tip', 'ヒント'],
      ['IMPORTANT', 'important', '重要'],
      ['WARNING', 'warning', '注意'],
      ['CAUTION', 'caution', '警告'],
    ] as const) {
      const html = renderMarkdown(`> [!${kind}]\n> 本文 **強調**`);
      expect(html).toContain(`md-alert md-alert-${cls}`);
      expect(html).toContain(`<div class="md-alert-title">${title}</div>`);
      expect(html).toContain('<strong>強調</strong>');
    }
    expect(renderMarkdown('> ただの引用')).toContain('<blockquote>');
  });

  it('コードブロックは、エスケープされ、言語名が class に入る', () => {
    const html = renderMarkdown('```ts\nconst a = "<b>";\n```');
    expect(html).toContain('<pre class="md-code"><code class="language-ts">');
    expect(html).toContain('&lt;b&gt;');
  });

  it('mermaid：図の記述（A-->B のような記号を含む）を、壊さずに、プレースホルダに持つ', () => {
    const html = renderMarkdown('```mermaid\nflowchart LR\n  A-->B\n```');
    const slot = new DOMParser().parseFromString(html, 'text/html').querySelector('.md-diagram');
    expect(slot?.getAttribute('data-src')).toBe('flowchart LR\n  A-->B');
  });

  it('画像は、data:image/* と http(s) だけ。押せて（拡大）、代替文字が入る', () => {
    const html = renderMarkdown('![図](data:image/png;base64,AAAA)');
    const img = new DOMParser().parseFromString(html, 'text/html').querySelector('img');
    expect(img?.getAttribute('class')).toBe('md-img');
    expect(img?.getAttribute('alt')).toBe('図');
    expect(img?.nextElementSibling?.className).toBe('md-fig-slot'); // 「拡大表示」ボタンの置き場
    expect(isSafeImageSrc('data:image/svg+xml;utf8,<svg/>')).toBe(true);
    expect(isSafeImageSrc('data:text/html;base64,AA')).toBe(false);
    expect(isSafeImageSrc('file:///etc/passwd')).toBe(false);
  });

  it('CRLF・タブ・ヌル文字を含んでも、壊れない', () => {
    expect(renderMarkdown('a\r\nb\u0000c\td', { inline: true })).toBe('a bc    d');
  });

  it('plainText：Markdown の記号を外す', () => {
    expect(plainText('**太字** と [リンク](https://example.com) と `code`')).toBe('太字 と リンク と code');
  });
});

describe('<Md>', () => {
  afterEach(() => useZoom.setState({ zoomed: null }));

  it('インラインは span、ブロックは div（md クラス）。空なら何も描かない', () => {
    const { container, rerender } = render(<Md inline src="**a**" />);
    expect(container.querySelector('span strong')?.textContent).toBe('a');
    rerender(<Md src="段落" />);
    expect(container.querySelector('div.md p')?.textContent).toBe('段落');
    rerender(<Md src="" />);
    expect(container.innerHTML).toBe('');
  });

  it('画像は、押すと拡大表示の状態になる。「拡大表示」ボタンは、キーボード（Enter）でも開ける', async () => {
    installBrowserFakes();
    render(<Md src="![図](data:image/png;base64,AAAA)" />);
    await userEvent.click(screen.getByRole('img', { name: '図' }));
    expect(useZoom.getState().zoomed).toEqual({ kind: 'image', src: 'data:image/png;base64,AAAA', alt: '図' });
    useZoom.getState().close();
    screen.getByRole('button', { name: '拡大表示：図' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(useZoom.getState().zoomed?.kind).toBe('image');
  });

  it('リンクの中の画像は、リンクを開く操作なので、拡大しない（ボタンも出さない）', async () => {
    render(<Md src="[![図](data:image/png;base64,AAAA)](https://example.com)" />);
    document.addEventListener('click', (e) => e.preventDefault(), { once: true }); // リンクの移動（jsdom は未対応）を止める
    await userEvent.click(screen.getByRole('img', { name: '図' }));
    expect(useZoom.getState().zoomed).toBeNull();
    expect(screen.queryByRole('button', { name: /拡大表示/ })).toBeNull();
  });

  it('mermaid が無ければ、元の記述を表示する（図を描けなかったと知らせる）', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<Md src={'```mermaid\nflowchart LR\n  A-->B\n```'} />);
    await waitFor(() => expect(container.querySelector('.md-mermaid[data-state="failed"]')).not.toBeNull());
    expect(container.querySelector('.md-mermaid pre code')?.textContent).toBe('flowchart LR\n  A-->B');
    expect(container.textContent).toContain('図を描けなかったため');
  });

  it('mermaid があれば、SVG にして、押すと拡大する', async () => {
    const render_ = vi.fn(async (_id: string, source: string) => ({
      svg: `<svg data-source="${source.length}"></svg>`,
    }));
    Reflect.set(globalThis, 'mermaid', { initialize: vi.fn(), render: render_ });
    try {
      const { container } = render(<Md src={'```mermaid\nflowchart LR\n  A-->B\n```'} />);
      await waitFor(() => expect(container.querySelector('.md-mermaid[data-state="done"] svg')).not.toBeNull());
      expect(render_).toHaveBeenCalledWith(expect.any(String), 'flowchart LR\n  A-->B');
      await userEvent.click(screen.getByRole('button', { name: '拡大表示：図' }));
      expect(useZoom.getState().zoomed?.kind).toBe('svg');
    } finally {
      Reflect.deleteProperty(globalThis, 'mermaid');
    }
  });
});

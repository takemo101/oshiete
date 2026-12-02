// @vitest-environment jsdom
// ```drawio が、Markdown の中で、図（SVG）になる：プレースホルダが XML を壊さずに持つ・描く・拡大表示・失敗は理由とソースを文字で見せる・安全
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Md } from '../../../src/web/markdown/Md';
import { renderMarkdown } from '../../../src/web/markdown/render';
import { useZoom } from '../../../src/web/markdown/zoom-store';
import { vertex, wrap } from '../../support/drawio';
import { installBrowserFakes } from '../support';

const fence = (xml: string): string => `\`\`\`drawio\n${xml}\n\`\`\``;

const FLOW = wrap(
  vertex('a', 0, 0, 100, 40, 'rounded=1;whiteSpace=wrap;html=1', '開始') +
    vertex('b', 200, 0, 100, 40, 'rhombus', '分岐') +
    `<mxCell id="e" value="はい" style="edgeStyle=orthogonalEdgeStyle" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`,
);

beforeEach(() => {
  // jsdom は canvas を持たない（文字幅は、近似で測る）。未実装の警告を、出さない
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  installBrowserFakes();
});

afterEach(() => {
  useZoom.setState({ zoomed: null });
  vi.restoreAllMocks();
});

describe('drawio のプレースホルダ', () => {
  it('XML（<・>・"・& を含む）を、壊さずに、data-src に持つ。mermaid とは、別の目印', () => {
    const xml = '<mxGraphModel a="1 & 2"><root><mxCell id="0" value="&lt;b&gt;"/></root></mxGraphModel>';
    const html = renderMarkdown(fence(xml));
    const slot = new DOMParser().parseFromString(html, 'text/html').querySelector('.md-diagram-drawio');
    expect(slot?.getAttribute('data-src')).toBe(xml);
    expect(slot?.classList.contains('md-diagram')).toBe(true);
  });

  it('XML の中の <script>・属性の終わりを装う文字は、要素にならない（DOMPurify を通る）', () => {
    const html = renderMarkdown(
      fence('<mxGraphModel><root>"><script>alert(1)</script><img src=x onerror=alert(2)></root></mxGraphModel>'),
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script, img').length).toBe(0);
    expect(doc.querySelectorAll('.md-diagram-drawio').length).toBe(1);
  });
});

describe('<Md> の ```drawio', () => {
  it('SVG の図になる（文字は文字・スクリプトも、外部の資源もない）。中央の枠と、「拡大表示」ボタン', async () => {
    const { container } = render(<Md src={`説明\n\n${fence(FLOW)}`} />);
    await waitFor(() => expect(container.querySelector('.md-drawio[data-state="done"] svg.dx-svg')).not.toBeNull());
    const svg = container.querySelector('.md-drawio-svg svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect([...(svg?.querySelectorAll('text') ?? [])].map((t) => t.textContent)).toEqual(['開始', '分岐', 'はい']);
    expect(container.querySelectorAll('script, foreignObject, image, style, a, [href], [style]').length).toBe(0);
    expect(screen.getByRole('button', { name: '拡大表示：図' })).toBeTruthy();
  });

  it('「拡大表示」ボタン（キーボードも）・図を押す、で拡大表示。拡大表示には、描いた SVG の複製が渡り、本文の図は残る', async () => {
    const { container } = render(<Md src={fence(FLOW)} />);
    await waitFor(() => expect(container.querySelector('.md-drawio svg.dx-svg')).not.toBeNull());
    const original = container.querySelector('.md-drawio-svg svg');
    await userEvent.click(screen.getByRole('button', { name: '拡大表示：図' }));
    const zoomed = useZoom.getState().zoomed;
    expect(zoomed?.kind).toBe('svg');
    if (zoomed?.kind !== 'svg') throw new Error('svg の拡大表示ではありません');
    expect(zoomed.node).not.toBe(original);
    expect(zoomed.node.getAttribute('viewBox')).toBe(original?.getAttribute('viewBox'));
    expect(container.querySelector('.md-drawio-svg svg')).toBe(original);
    useZoom.getState().close();
    screen.getByRole('button', { name: '拡大表示：図' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(useZoom.getState().zoomed?.kind).toBe('svg');
    useZoom.getState().close();
    if (!original) throw new Error('図がありません');
    await userEvent.click(original); // 図を押しても開く
    expect(useZoom.getState().zoomed?.kind).toBe('svg');
  });

  it('描けない図は、理由と元の XML を、文字で見せる（失敗を、成功に見せない）', async () => {
    const xml = '<mxGraphModel><root><mxCell id="0"/>';
    const { container } = render(<Md src={fence(xml)} />);
    await waitFor(() => expect(container.querySelector('.md-drawio[data-state="failed"]')).not.toBeNull());
    expect(container.querySelector('.md-drawio-reason')?.textContent).toContain('XML を読めません');
    expect(container.querySelector('.md-drawio pre code')?.textContent).toBe(xml);
    expect(container.querySelector('svg.dx-svg')).toBeNull();
    expect(screen.queryByRole('button', { name: /拡大表示/ })).toBeNull();
  });

  it('描けても、空の図は、理由つきの失敗', async () => {
    const { container } = render(
      <Md src={fence('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>')} />,
    );
    await waitFor(() => expect(container.querySelector('.md-drawio[data-state="failed"]')).not.toBeNull());
    expect(container.querySelector('.md-drawio-reason')?.textContent).toContain('描く図形がありません');
  });

  it('未対応の図形は、四角で描き、図の下に注記を出す', async () => {
    const xml = wrap(vertex('a', 0, 0, 100, 40, 'shape=mxgraph.bpmn.gateway2', 'x'));
    const { container } = render(<Md src={fence(xml)} />);
    await waitFor(() => expect(container.querySelector('.md-drawio-note')).not.toBeNull());
    expect(container.querySelector('.md-drawio-note')?.textContent).toContain('mxgraph.bpmn.gateway2');
    expect(container.querySelector('.md-drawio-svg rect')).not.toBeNull();
  });

  it('同じ図が 2 つあっても、どちらも描かれる（描いた SVG は、複製して置く）', async () => {
    const { container } = render(<Md src={`${fence(FLOW)}\n\n${fence(FLOW)}`} />);
    await waitFor(() => expect(container.querySelectorAll('.md-drawio-svg svg.dx-svg')).toHaveLength(2));
  });

  it('mermaid と drawio が同じ Markdown にあっても、それぞれの描き方で描く（mermaid が無ければ、mermaid だけが失敗）', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<Md src={`${fence(FLOW)}\n\n\`\`\`mermaid\nflowchart LR\n  A-->B\n\`\`\``} />);
    await waitFor(() => expect(container.querySelector('.md-mermaid[data-state="failed"]')).not.toBeNull());
    await waitFor(() => expect(container.querySelector('.md-drawio[data-state="done"]')).not.toBeNull());
  });
});

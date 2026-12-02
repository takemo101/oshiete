// mermaid の図 1 つ。描けたら SVG（真ん中。右上の「拡大表示」ボタンか、図を押すと拡大）。描けなければ、元の記述を `<pre>` で見せる。
import { useRef } from 'react';
import { useDiagram } from './mermaid';
import { ZoomButton } from './ZoomButton';
import { noteDown, opensZoom } from './zoom-gesture';
import { useZoom } from './zoom-store';
import { cloneSvgForZoom } from './zoom-svg';

export function MermaidView({ source }: { readonly source: string }) {
  const drawing = useDiagram(source);
  const figure = useRef<HTMLDivElement>(null);
  const openZoom = useZoom((s) => s.open);

  if (drawing.status === 'pending') {
    return (
      <div className="md-mermaid" data-state="pending" aria-busy="true">
        図を描いています…
      </div>
    );
  }
  if (drawing.status === 'failed') {
    return (
      <div className="md-mermaid" data-state="failed">
        <pre className="md-code">
          <code>{source}</code>
        </pre>
        <div className="hint">図を描けなかったため、元の記述を表示しています</div>
      </div>
    );
  }
  // 拡大表示には、描いた SVG の複製（id を付け替えたもの）を渡す。本文の DOM は、動かさない
  const zoom = () => {
    const svg = figure.current?.querySelector('svg');
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    openZoom({ kind: 'svg', node: cloneSvgForZoom(svg), size: { w: box.width, h: box.height } });
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: マウスの近道。キーボードは、「拡大表示」ボタン
    // biome-ignore lint/a11y/useKeyWithClickEvents: 同上
    <div
      ref={figure}
      className="md-mermaid"
      data-state="done"
      onPointerDown={noteDown}
      onClick={(e) => {
        if (opensZoom(e.nativeEvent)) zoom();
      }}
    >
      <div
        className="md-mermaid-svg"
        // mermaid が、securityLevel: 'strict' で作った SVG（スクリプトなし）
        // biome-ignore lint/security/noDangerouslySetInnerHtml: 上記のとおり、mermaid 自身が無害化した SVG
        dangerouslySetInnerHTML={{ __html: drawing.svg }}
      />
      <ZoomButton subject="図" onZoom={zoom} />
    </div>
  );
}

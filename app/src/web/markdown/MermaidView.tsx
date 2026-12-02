// mermaid の図 1 つ。描けたら SVG（真ん中。右上の「拡大表示」ボタンか、図を押すと拡大）。描けなければ、元の記述を `<pre>` で見せる。
import { DiagramFrame } from './DiagramFrame';
import { useDiagram } from './mermaid';

export function MermaidView({ source }: { readonly source: string }) {
  const drawing = useDiagram(source);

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
  return (
    <DiagramFrame className="md-mermaid">
      <div
        className="md-mermaid-svg"
        // mermaid が、securityLevel: 'strict' で作った SVG（スクリプトなし）
        // biome-ignore lint/security/noDangerouslySetInnerHtml: 上記のとおり、mermaid 自身が無害化した SVG
        dangerouslySetInnerHTML={{ __html: drawing.svg }}
      />
    </DiagramFrame>
  );
}

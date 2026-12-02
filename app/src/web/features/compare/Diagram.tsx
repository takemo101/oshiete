// mermaid の図（プレビューのブロック）。描画は、`markdown/` の既存のもの（securityLevel: 'strict'）。描けなければ、元の記述を見せる。
import { useDiagram } from '../../markdown/mermaid';

export function Diagram({ source }: { readonly source: string }) {
  const drawing = useDiagram(source);

  if (drawing.status === 'pending') {
    return (
      <div className="cmp-diagram" data-state="pending" aria-busy="true">
        図を描いています…
      </div>
    );
  }
  if (drawing.status === 'failed') {
    return (
      <div className="cmp-diagram" data-state="failed">
        <pre className="cmp-pre">
          <code>{source}</code>
        </pre>
        <div className="hint">図を描けなかったため、元の記述を表示しています</div>
      </div>
    );
  }
  return (
    <div
      className="cmp-diagram"
      data-state="done"
      role="img"
      aria-label="図"
      // mermaid が、securityLevel: 'strict' で作った SVG（スクリプトなし）
      // biome-ignore lint/security/noDangerouslySetInnerHtml: 上記のとおり、mermaid 自身が無害化した SVG
      dangerouslySetInnerHTML={{ __html: drawing.svg }}
    />
  );
}

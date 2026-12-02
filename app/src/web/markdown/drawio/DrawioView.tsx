// draw.io の図 1 つ。描けたら SVG（真ん中。拡大表示は、mermaid と同じ `DiagramFrame`）と、代用・無視したことの注記。
// 描けなければ、理由と、元の XML を文字で見せる（mermaid の失敗と同じ形）。SVG は、`drawio/` が作った要素の複製を、DOM に置く（HTML の文字列を使わない）。
import { useLayoutEffect, useRef } from 'react';
import { DiagramFrame } from '../DiagramFrame';
import { SOURCE_SHOWN } from './limits';
import { useDrawio } from './use-drawio';

/** 描いた SVG の複製を置く場所（キャッシュした要素を、複数の場所に置けるように、複製する） */
function SvgSlot({ svg }: { readonly svg: SVGSVGElement }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current?.replaceChildren(svg.cloneNode(true));
  }, [svg]);
  return <div ref={host} className="md-drawio-svg" />;
}

export function DrawioView({ source }: { readonly source: string }) {
  const drawing = useDrawio(source);

  if (drawing.status === 'pending') {
    return (
      <div className="md-drawio" data-state="pending" aria-busy="true">
        図を描いています…
      </div>
    );
  }
  if (drawing.status === 'failed') {
    const shown = source.length > SOURCE_SHOWN ? `${source.slice(0, SOURCE_SHOWN)}\n…（以下省略）` : source;
    return (
      <div className="md-drawio" data-state="failed">
        <div className="md-drawio-reason">図を描画できませんでした（draw.io）：{drawing.reason}</div>
        <pre className="md-code">
          <code>{shown}</code>
        </pre>
        <div className="hint">図を描けなかったため、元の記述を表示しています</div>
      </div>
    );
  }
  const { svg, notes } = drawing.figure;
  return (
    <DiagramFrame className="md-drawio">
      <SvgSlot svg={svg} />
      {notes.length > 0 ? <div className="md-drawio-note">※ {notes.join('／')}</div> : null}
    </DiagramFrame>
  );
}

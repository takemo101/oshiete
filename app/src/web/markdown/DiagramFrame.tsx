// 描けた図（mermaid・draw.io）の枠：真ん中に置き、右上の「拡大表示」ボタンか、図を押すと、拡大表示（`ZoomViewer`）で開く。
// 拡大表示には、描いた SVG の複製（id を付け替えたもの）を渡す。本文の DOM は、動かさない。
import { type ReactNode, useRef } from 'react';
import { ZoomButton } from './ZoomButton';
import { noteDown, opensZoom } from './zoom-gesture';
import { useZoom } from './zoom-store';
import { cloneSvgForZoom } from './zoom-svg';

interface DiagramFrameProps {
  /** 枠の class（図の種類ごとの見た目） */
  readonly className: string;
  /** 図（枠の中の、最初の `<svg>` が、拡大表示の対象。`ZoomButton` の絵は、図のあとに置かれる） */
  readonly children: ReactNode;
}

export function DiagramFrame({ className, children }: DiagramFrameProps) {
  const figure = useRef<HTMLDivElement>(null);
  const openZoom = useZoom((s) => s.open);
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
      className={className}
      data-state="done"
      onPointerDown={noteDown}
      onClick={(e) => {
        if (opensZoom(e.nativeEvent)) zoom();
      }}
    >
      {children}
      <ZoomButton subject="図" onZoom={zoom} />
    </div>
  );
}

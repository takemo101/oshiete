// プレビューの枠：中身（ブロック）の上に、ピンの層と、ピンを立てるための「受け皿」（透明）と、「拡大」ボタンを重ねる。
// ピンの位置（%）は、この枠の箱が基準（左上 0・右下 100）。
import { type MouseEvent, type ReactNode, useRef } from 'react';
import { ExpandIcon } from '../chrome/icons';
import { PinLayer } from './PinLayer';
import { type Surface, usePinBoard } from './pin-board';
import { CENTER, percentIn, type Spot } from './pins';
import type { Size } from './view-math';

export interface PinFrameProps {
  readonly spot: Spot;
  readonly surface: Surface;
  /** 「案 A・モックアップ」 */
  readonly label: string;
  /** カードの上：「拡大」ボタンを出す。押された枠の大きさと、ボタンを渡す */
  readonly onZoom?: (size: Size, trigger: HTMLElement) => void;
  /** 拡大ビューア：決まった大きさの箱いっぱいに広げる */
  readonly fill?: boolean;
  readonly children: ReactNode;
}

export function PinFrame({ spot, surface, label, onZoom, fill = false, children }: PinFrameProps) {
  const board = usePinBoard();
  const frame = useRef<HTMLDivElement>(null);
  const zoomButton = useRef<HTMLButtonElement>(null);

  const place = (e: MouseEvent<HTMLButtonElement>) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    // Enter・Space の click には、座標がない（detail が 0）：真ん中に立てる（そこから矢印キーで動かせる）
    board.place(spot, e.detail === 0 ? CENTER : percentIn(box, e.clientX, e.clientY), 'card');
  };

  // 「拡大」ボタンでも、プレビューそのもの（コメントモードでないとき）を押しても、開く
  const zoom = () => {
    const box = frame.current?.getBoundingClientRect();
    const trigger = zoomButton.current;
    if (box && trigger) onZoom?.({ w: box.width, h: box.height }, trigger);
  };

  return (
    <div className="cmp-frame" ref={frame} data-fill={fill ? '' : undefined} data-surface={surface}>
      <div className="cmp-box">{children}</div>
      {surface === 'card' && board.mode ? (
        <button type="button" className="cmp-hit" aria-label={`${label}にピンを付ける`} onClick={place} />
      ) : null}
      {surface === 'card' && !board.mode && onZoom ? (
        // 押すと拡大する面（キーボードでは、下の「拡大」ボタン）。iframe の上に重ねて、押しを受ける
        <button type="button" className="cmp-hit cmp-hit-zoom" tabIndex={-1} aria-hidden="true" onClick={zoom} />
      ) : null}
      {surface === 'viewer' ? <div className="cmp-hit cmp-hit-viewer" aria-hidden="true" /> : null}
      <PinLayer spot={spot} surface={surface} frame={frame} />
      {onZoom ? (
        <button type="button" className="cmp-zoom" ref={zoomButton} aria-label={`${label}を拡大`} onClick={zoom}>
          <ExpandIcon />
          拡大
        </button>
      ) : null}
    </div>
  );
}

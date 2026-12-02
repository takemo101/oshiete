// カードの下の「ピン付きコメント」の一覧：#n・どこか（案・ブロック）・本文・「位置へ」。どこを押しても、対応するピンが光り、見える場所に動く。
import type { RefObject } from 'react';
import { pinWhere } from '../../../shared';
import { usePinBoard } from './pin-board';

const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function PinList({ root, titleId }: { readonly root: RefObject<HTMLElement | null>; readonly titleId: string }) {
  const board = usePinBoard();
  const { question, pins } = board;
  if (pins.length === 0) return null;

  const jump = (index: number) => {
    board.flash(index);
    root.current
      ?.querySelector<HTMLElement>(`.cmp-grid .cmp-pin[data-pin-index="${index}"]`)
      ?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  };

  return (
    <section className="cmp-pinlist" aria-labelledby={titleId}>
      <h3 className="cmp-sub" id={titleId}>
        ピン付きコメント <span className="cmp-count">{pins.length} 件</span>
      </h3>
      <ol className="cmp-pinrows">
        {pins.map((pin, index) => (
          // ピンには ID がなく、並びの順が、番号
          // biome-ignore lint/suspicious/noArrayIndexKey: 上記のとおり、添字が、ピンの同一性
          <li key={index}>
            <button type="button" className="cmp-pinrow" onClick={() => jump(index)}>
              <span className="cmp-pinno">#{index + 1}</span>
              <span className="cmp-pinwhere">{pinWhere(question, pin)}</span>
              <span className="cmp-pintext">{pin.text}</span>
              <span className="cmp-pingo">位置へ</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

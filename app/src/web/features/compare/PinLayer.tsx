// プレビューの上に重ねる、ピンの層：番号つきの印（ドラッグで動かす・押すと編集）と、コメントの入力（ポップオーバー）。
import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react';
import type { Pin } from '../../../shared';
import { isComposing } from '../keys';
import { type Surface, usePinBoard } from './pin-board';
import { isOn, type Position, percentIn, type Spot } from './pins';

const DRAG_START_PX = 4;
const NUDGE = 2;
const NUDGE_BIG = 10;

type Frame = RefObject<HTMLElement | null>;

/** ポップオーバーの幅（画面の px。CSS の `.cmp-pop` と同じ） */
const POP_WIDTH = 280;

/** ポップオーバーを、ピンのどちら側へ伸ばすか：枠の端で、はみ出さない側へ */
function sideOf(at: Position, frame: Frame): 'start' | 'center' | 'end' {
  const width = frame.current?.getBoundingClientRect().width ?? 0;
  const px = (at.x / 100) * width;
  if (width <= POP_WIDTH) return px < width / 2 ? 'start' : 'end';
  if (px < POP_WIDTH / 2) return 'start';
  return px > width - POP_WIDTH / 2 ? 'end' : 'center';
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** 立っているピン。つかんで動かせる（マウス・タッチ）。押す（動かさない）と、コメントを直す */
function PinMarker({
  index,
  pin,
  surface,
  frame,
}: {
  readonly index: number;
  readonly pin: Pin;
  readonly surface: Surface;
  readonly frame: Frame;
}) {
  const board = usePinBoard();
  const [drag, setDrag] = useState<Position | null>(null);
  const grab = useRef<{ x: number; y: number; dx: number; dy: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);

  const at = drag ?? pin;
  const editing =
    board.editing?.kind === 'existing' && board.editing.index === index && board.editing.surface === surface;
  const positionOf = (e: PointerEvent, offsetX: number, offsetY: number): Position | null => {
    const box = frame.current?.getBoundingClientRect();
    return box ? percentIn(box, e.clientX - offsetX, e.clientY - offsetY) : null;
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation(); // 拡大ビューアの「動かす」を始めない
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    grab.current = {
      x: e.clientX,
      y: e.clientY,
      dx: e.clientX - (rect.left + rect.width / 2),
      dy: e.clientY - (rect.top + rect.height / 2),
      moved: false,
    };
    justDragged.current = false;
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const g = grab.current;
    if (!g) return;
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < DRAG_START_PX) return;
    g.moved = true;
    setDrag(positionOf(e, g.dx, g.dy));
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const g = grab.current;
    grab.current = null;
    if (!g?.moved) return;
    justDragged.current = true; // このあとの click は、「押した」ではなく「動かした」
    const to = positionOf(e, g.dx, g.dy);
    setDrag(null);
    if (to) board.move(index, to);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = ARROWS[e.key];
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const size = e.shiftKey ? NUDGE_BIG : NUDGE;
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    const cx = box.left + (pin.x / 100) * box.width + step[0] * (size / 100) * box.width;
    const cy = box.top + (pin.y / 100) * box.height + step[1] * (size / 100) * box.height;
    board.move(index, percentIn(box, cx, cy));
  };

  return (
    <button
      type="button"
      className="cmp-pin"
      style={{ left: `${at.x}%`, top: `${at.y}%` }}
      data-pin-index={index}
      data-hot={board.hot === index ? '' : undefined}
      data-editing={editing ? '' : undefined}
      data-dragging={drag ? '' : undefined}
      aria-label={`ピン ${index + 1}：${pin.text}（押すと直せます。矢印キーで動かせます）`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        grab.current = null;
        setDrag(null);
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (justDragged.current) justDragged.current = false;
        else board.open(index, surface);
      }}
      onKeyDown={onKeyDown}
    >
      {index + 1}
    </button>
  );
}

/** コメントの入力：Enter で確定・Shift+Enter で改行・Esc で取り消し。空のまま確定したら、ピンを捨てる */
function PinEditor({
  number,
  at,
  frame,
  initial,
  existing,
  onDelete,
}: {
  readonly number: number;
  readonly frame: Frame;
  readonly at: Position;
  readonly initial: string;
  readonly existing: boolean;
  readonly onDelete: () => void;
}) {
  const board = usePinBoard();
  const [text, setText] = useState(initial);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposing(e.nativeEvent)) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      board.commit(text);
    } else if (e.key === 'Escape') {
      e.preventDefault(); // 拡大ビューアの中でも、ビューアは閉じず、入力だけを取り消す
      e.stopPropagation();
      board.cancel();
    }
  };

  const h = sideOf(at, frame);
  const v = at.y > 60 ? 'above' : 'below';
  return (
    <fieldset
      className="cmp-pop"
      style={{ left: `${at.x}%`, top: `${at.y}%` }}
      data-h={h}
      data-v={v}
      onPointerDown={(e) => e.stopPropagation()} // 拡大ビューアの「動かす」を始めない
    >
      <legend className="sr-only">ピン {number} のコメント</legend>
      <textarea
        ref={input}
        className="txt cmp-pop-in"
        rows={3}
        value={text}
        placeholder="この場所へのコメント"
        aria-label={`ピン ${number} のコメント`}
        onChange={(e) => {
          setText(e.target.value);
          board.track(e.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="cmp-pop-foot">
        <span className="cmp-pop-hint">Enter で決定・Shift+Enter で改行・Esc で取り消し</span>
        <span className="cmp-pop-ops">
          {existing ? (
            <button type="button" className="btn ghost sm cmp-del" onClick={onDelete}>
              削除
            </button>
          ) : null}
          <button type="button" className="btn ghost sm" onClick={board.cancel}>
            取り消し
          </button>
          <button type="button" className="btn primary sm" onClick={() => board.commit(text)}>
            決定
          </button>
        </span>
      </div>
    </fieldset>
  );
}

/** 1 つのプレビュー（案 × 添字）に立っているピンと、いま書いているピン */
export function PinLayer({
  spot,
  surface,
  frame,
}: {
  readonly spot: Spot;
  readonly surface: Surface;
  readonly frame: Frame;
}) {
  const board = usePinBoard();
  const here = board.pins.flatMap((pin, index) => (isOn(pin, spot) ? [{ pin, index }] : []));
  const editing = board.editing?.surface === surface ? board.editing : null;
  const draft = editing?.kind === 'new' && isOn(editing.spot, spot) ? editing : null;
  const edited = editing?.kind === 'existing' ? board.pins[editing.index] : undefined;

  return (
    <div className="cmp-pins">
      {here.map(({ pin, index }) => (
        <PinMarker key={index} index={index} pin={pin} surface={surface} frame={frame} />
      ))}
      {draft ? (
        <>
          <span
            className="cmp-pin is-draft"
            style={{ left: `${draft.at.x}%`, top: `${draft.at.y}%` }}
            aria-hidden="true"
          >
            {board.pins.length + 1}
          </span>
          <PinEditor
            key={`new-${draft.at.x}-${draft.at.y}`}
            number={board.pins.length + 1}
            at={draft.at}
            frame={frame}
            initial=""
            existing={false}
            onDelete={board.cancel}
          />
        </>
      ) : null}
      {editing?.kind === 'existing' && edited && isOn(edited, spot) ? (
        <PinEditor
          key={`pin-${editing.index}`}
          number={editing.index + 1}
          at={edited}
          frame={frame}
          initial={edited.text}
          existing
          onDelete={() => board.remove(editing.index)}
        />
      ) : null}
    </div>
  );
}

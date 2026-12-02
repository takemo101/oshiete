// 拡大ビューア（`<dialog>`）：プレビュー（画像・モックアップ・図）を、大きく見る。
// ホイール・ピンチ・「＋ − 0」キーでズーム、ドラッグでパン、Esc で閉じる。ここでも、ピンを立てられる（同じ `pins` に入る）。
// 拡大は、カードに出ていた枠の大きさ（px）のまま、倍率だけを変える。中身の配置が変わらないので、ピンの位置（%）は、カードと同じ場所を指す。
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pinWhere } from '../../../shared';
import { isClickGesture, wheelFactor } from '../../markdown/zoom-math';
import { Dialog } from '../dialog/Dialog';
import { isComposing, isTextual } from '../keys';
import { BlockBody } from './BlockBody';
import { PinFrame } from './PinFrame';
import { usePinBoard } from './pin-board';
import { percentIn, type Spot } from './pins';
import { fitView, MAX_SCALE, MIN_SCALE, panBy, type Size, STEP, type View, zoomAt } from './view-math';

export interface ViewerTarget {
  readonly spot: Spot;
  /** カードに出ていた枠の大きさ（px） */
  readonly size: Size;
}

const PAN_STEP = 60;

interface Pointer {
  readonly x: number;
  readonly y: number;
}

export function Viewer({ target, onClose }: { readonly target: ViewerTarget; readonly onClose: () => void }) {
  const board = usePinBoard();
  const { question } = board;
  const block = question.options.find((o) => o.id === target.spot.opt)?.preview?.[target.spot.block];
  const title = pinWhere(question, target.spot);

  const viewport = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  // 開いて、窓の大きさが決まるまでは、見せない（全体表示に合わせる前の、ちらつきを避ける）
  const [ready, setReady] = useState(false);
  // 利用者が動かしたら、窓の大きさが変わっても、勝手に全体表示へ戻さない
  const touched = useRef(false);
  const pointers = useRef(new Map<number, Pointer>());
  const gesture = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const sizeOfViewport = (): Size => ({
    w: viewport.current?.clientWidth ?? 0,
    h: viewport.current?.clientHeight ?? 0,
  });
  const showAll = () => {
    touched.current = false;
    setView(fitView(sizeOfViewport(), target.size));
  };
  const adjust = (change: (v: View) => View) => {
    touched.current = true;
    setView(change);
  };
  const zoomAtCenter = (factor: number) => {
    const { w, h } = sizeOfViewport();
    adjust((v) => zoomAt(v, factor, w / 2, h / 2));
  };

  // 開いたとき（<dialog> が開いて、窓の大きさが決まってから）、全体が収まる倍率で、中央に置く。窓の大きさが変わったときも、動かしていなければ、合わせ直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開くたび（target が変わるとき）だけ。showAll は、毎回作り直される関数
  useEffect(() => {
    showAll();
    setReady(true);
    const onResize = () => {
      if (!touched.current) setView(fitView(sizeOfViewport(), target.size));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [target]);

  // ピンの印・入力欄は、倍率に関わらず、同じ大きさで見せる（CSS が、この変数で、打ち消す）
  useLayoutEffect(() => {
    stage.current?.style.setProperty('--cmp-z', String(view.scale));
  }, [view.scale]);

  // ホイールで、ズーム（ページが動かないように、passive: false で、既定の動きを止める）
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      touched.current = true;
      setView((v) =>
        zoomAt(v, wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey), e.clientX - rect.left, e.clientY - rect.top),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // キー：＋ − 0 でズーム、矢印で移動、C でコメントモード。（Esc は、<dialog> が閉じる）
  const mode = board.mode;
  const setMode = board.setMode;
  // biome-ignore lint/correctness/useExhaustiveDependencies: showAll・zoomAtCenter は、毎回作り直される関数（中で使う値は、refs と setState だけ）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isComposing(e) || e.altKey || e.ctrlKey || e.metaKey || isTextual(e.target)) return;
      const handled = (): void => e.preventDefault();
      switch (e.key) {
        case '+':
        case '=':
          handled();
          return zoomAtCenter(STEP);
        case '-':
        case '_':
          handled();
          return zoomAtCenter(1 / STEP);
        case '0':
          handled();
          return showAll();
        case 'c':
        case 'C':
          handled();
          return setMode(!mode);
        case 'ArrowLeft':
          handled();
          return adjust((v) => panBy(v, PAN_STEP, 0));
        case 'ArrowRight':
          handled();
          return adjust((v) => panBy(v, -PAN_STEP, 0));
        case 'ArrowUp':
          handled();
          return adjust((v) => panBy(v, 0, PAN_STEP));
        case 'ArrowDown':
          handled();
          return adjust((v) => panBy(v, 0, -PAN_STEP));
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mode, setMode, target]);

  const placeAt = (e: PointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
    board.place(target.spot, percentIn(box, e.clientX, e.clientY), 'viewer');
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current =
      pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : { x: 0, y: 0, moved: true };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const before = pointers.current.get(e.pointerId);
    const g = gesture.current;
    if (!before || !g) return;
    const now = { x: e.clientX, y: e.clientY };
    if (pointers.current.size >= 2) {
      // ピンチ：2 本の指の距離の変化で、ズーム。中点の動きで、パン
      const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
      pointers.current.set(e.pointerId, now);
      if (!other) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(now.x - other.x, now.y - other.y);
      const mid = { x: (now.x + other.x) / 2 - rect.left, y: (now.y + other.y) / 2 - rect.top };
      const shift = { x: (now.x - before.x) / 2, y: (now.y - before.y) / 2 };
      adjust((v) => {
        const zoomed = was > 0 ? zoomAt(v, is / was, mid.x, mid.y) : v;
        return panBy(zoomed, shift.x, shift.y);
      });
      return;
    }
    pointers.current.set(e.pointerId, now);
    if (!g.moved && isClickGesture(g, now)) return;
    g.moved = true;
    adjust((v) => panBy(v, now.x - before.x, now.y - before.y));
  };
  const endPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (pointers.current.size === 0) {
      gesture.current = null;
      // 動かさずに離した：コメントモードなら、そこにピンを立てる
      if (g && !g.moved && e.type === 'pointerup' && board.mode) placeAt(e);
    }
  };

  if (!block) return null;
  return (
    <Dialog className="cmp-viewer" label={`${title}の拡大表示`} onClose={onClose}>
      <header className="cmp-vbar">
        <h2 className="cmp-vtitle">{title}</h2>
        <div className="cmp-vtools" role="toolbar" aria-label="大きさ">
          <button
            type="button"
            className="icon-btn"
            aria-label="小さくする"
            disabled={view.scale <= MIN_SCALE}
            onClick={() => zoomAtCenter(1 / STEP)}
          >
            −
          </button>
          <output className="cmp-vzoom">{Math.round(view.scale * 100)}%</output>
          <button
            type="button"
            className="icon-btn"
            aria-label="大きくする"
            disabled={view.scale >= MAX_SCALE}
            onClick={() => zoomAtCenter(STEP)}
          >
            ＋
          </button>
          <button type="button" className="btn ghost sm" onClick={showAll}>
            全体を表示
          </button>
        </div>
        <button type="button" className="chip-btn" aria-pressed={board.mode} onClick={() => board.setMode(!board.mode)}>
          コメントを付ける <kbd className="cmp-kbd">C</kbd>
        </button>
        <button type="button" className="btn ghost sm cmp-vclose" onClick={onClose}>
          閉じる
        </button>
      </header>
      <p className="cmp-vhint">
        {board.mode
          ? 'プレビューを押すと、その位置にコメントを付けられます。'
          : 'ホイール・ピンチで拡大縮小・ドラッグで移動・キー（＋ − 0）でも操作できます。Esc で閉じます。'}
      </p>
      <div
        className="cmp-vp"
        role="application"
        aria-label={`${title}（ドラッグで移動・ホイールで拡大縮小）`}
        data-pinning={board.mode ? '' : undefined}
        ref={viewport}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
      >
        <div
          className="cmp-stage"
          ref={stage}
          style={{
            width: target.size.w,
            height: target.size.h,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            visibility: ready ? 'visible' : 'hidden',
          }}
        >
          <PinFrame spot={target.spot} surface="viewer" label={title} fill>
            <BlockBody block={block} title={title} fill />
          </PinFrame>
        </div>
      </div>
      {board.notice ? (
        <p className="cmp-vnotice" role="status">
          {board.notice}
        </p>
      ) : null}
    </Dialog>
  );
}

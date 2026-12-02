// 拡大表示のポインター操作（ドラッグで移動・2 本の指でピンチ・背景を押して閉じる）の状態の移り変わり。計算は、`zoom-math.ts`。
import { type PointerEvent, type RefObject, useRef, useState } from 'react';
import { clampPan, FIT_EPS, isClickGesture, type Point, type Pose, pinchPose, type Size } from './zoom-math';

/** イベントの処理が、いつも、最新の値を読めるように、ステージが持つ値 */
export interface ZoomLive {
  readonly nat: Size | null;
  readonly view: Size;
  readonly fit: number;
  readonly pose: Pose;
}

interface DragState {
  readonly x: number;
  readonly y: number;
  readonly pose: Pose;
  moved: boolean;
  /** 押したのが、画像・図の上か（ドラッグで、ポインターを取り込むと、離したときの target は、取り込んだ要素になるので、押したときに決める） */
  readonly onContent: boolean;
}

const midOf = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export interface ZoomPointer {
  readonly panning: boolean;
  readonly onPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onPointerMove: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onPointerUp: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onPointerCancel: (e: PointerEvent<HTMLDivElement>) => void;
}

/**
 * ドラッグで移動。ほとんど動かなかったときは「押す」：画像・図の外（背景）なら、`onBackgroundPress`。2 本の指は、ピンチ（ズーム＋移動）。
 * `view`：窓の要素（ピンチの中心を、窓の中心からの位置にするため）。`setPose`：新しい姿勢を渡す。
 */
export function useZoomPointer(options: {
  readonly live: RefObject<ZoomLive>;
  readonly view: RefObject<HTMLElement | null>;
  readonly setPose: (pose: Pose) => void;
  readonly onBackgroundPress: () => void;
}): ZoomPointer {
  const { live, view, setPose, onBackgroundPress } = options;
  const [panning, setPanning] = useState(false);
  const drag = useRef<DragState | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ readonly dist: number; readonly mid: Point } | null>(null);

  /** 窓の中心の、画面上の位置 */
  const centerOfView = (): Point => {
    const r = view.current?.getBoundingClientRect();
    const size = live.current.view;
    return { x: (r?.left ?? 0) + size.w / 2, y: (r?.top ?? 0) + size.h / 2 };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('.zv-tools'))) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a && b) pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: midOf(a, b) };
      drag.current = null;
      setPanning(false);
      return;
    }
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      pose: live.current.pose,
      moved: false,
      onContent: e.target instanceof Element && e.target.closest('.zv-stage') !== null,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p) {
      const [a, b] = [...pointers.current.values()];
      const l = live.current;
      if (!a || !b || !l.nat || p.dist <= 0) return;
      const now = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: midOf(a, b) };
      setPose(pinchPose(l.pose, l.nat, l.view, l.fit, p, now, centerOfView()));
      pinch.current = now;
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (isClickGesture({ x: d.x, y: d.y }, { x: e.clientX, y: e.clientY })) return;
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId); // ドラッグが始まってから、取り込む（押しただけなら、click・dblclick の target を、変えない）
      if (live.current.pose.scale > live.current.fit + FIT_EPS) setPanning(true);
    }
    const l = live.current;
    if (!l.nat || d.pose.scale <= l.fit + FIT_EPS) return; // 全体表示では、動かさない
    setPose(
      clampPan({ scale: d.pose.scale, x: d.pose.x + e.clientX - d.x, y: d.pose.y + e.clientY - d.y }, l.nat, l.view),
    );
  };

  const end = (e: PointerEvent<HTMLDivElement>, cancelled: boolean): void => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null;
      return; // ピンチの終わりでは、閉じない
    }
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    if (cancelled || !d || d.moved) return; // ドラッグの終わりでは、閉じない
    if (!d.onContent) onBackgroundPress();
  };

  return {
    panning,
    onPointerDown,
    onPointerMove,
    onPointerUp: (e) => end(e, false),
    onPointerCancel: (e) => end(e, true),
  };
}

// 画像・図の拡大表示（`<dialog>`）：開いたときの初期表示は、全体に合わせて、窓の真ん中。ズームは、全体表示〜800%。
// ツールバー（ズームイン・ズームアウト・全体に合わせる・100%・倍率）・ホイール（カーソルを中心に）・ドラッグで移動・ダブルクリックで全体表示 ↔ 等倍・キー（＋ − 0）・ピンチ（タッチ）。
// Esc・背景・「×」で閉じる（ドラッグの終わりでは、閉じない）。閉じるとき、開いた要素へ、フォーカスが戻る（`<dialog>` の標準）。
// 図は、id を付け替えた複製（`zoom-svg.ts`）：本文の DOM は、何も動かさない。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog } from '../features/dialog/Dialog';
import {
  FIT_EPS,
  fitPose,
  fitScale,
  type Point,
  type Pose,
  type Size,
  toggleScale,
  wheelFactor,
  ZOOM_MAX,
  ZOOM_STEP,
  zoomAt,
} from './zoom-math';
import { useZoomPointer, type ZoomLive } from './zoom-pointer';
import { useZoom, type Zoomed } from './zoom-store';
import { svgNaturalSize } from './zoom-svg';

/** 窓の大きさ。測れないとき（まだ開いていない・jsdom）は、画面の大きさ */
function measure(el: HTMLElement | null): Size {
  const r = el?.getBoundingClientRect();
  return r && r.width > 0 && r.height > 0
    ? { w: r.width, h: r.height }
    : { w: window.innerWidth, h: window.innerHeight };
}

const EPS = FIT_EPS;

function ToolIcon({ d }: { readonly d: string }) {
  return (
    <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ICON_IN = 'M7 3v8M3 7h8M10.5 10.5 14 14';
const ICON_OUT = 'M3 7h8M10.5 10.5 14 14';
const ICON_FIT = 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4';
const ICON_CLOSE = 'M3.5 3.5l9 9M12.5 3.5l-9 9';

function ZoomStage({ target }: { readonly target: Zoomed }) {
  const viewRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Size>(() => measure(null));
  const [imageSize, setImageSize] = useState<Size | null>(null);
  const [custom, setCustom] = useState<Pose | null>(null); // null の間は、全体表示

  // 図は、複製の自然な大きさ。画像は、読み込んだ大きさ
  const nat: Size | null = target.kind === 'svg' ? svgNaturalSize(target.node, target.size) : imageSize;
  const fit = nat ? fitScale(nat, view, target.kind) : 1;
  const pose: Pose = custom ?? fitPose(fit);
  const atFit = pose.scale <= fit + EPS;
  const atMax = pose.scale >= Math.max(ZOOM_MAX, fit) - EPS;
  const atActual = Math.abs(pose.scale - 1) < EPS;

  // イベントの処理が、いつも、最新の値を読む
  const live = useRef<ZoomLive>({ nat, view, fit, pose });
  live.current = { nat, view, fit, pose };

  const closeDialog = useCallback(() => viewRef.current?.closest('dialog')?.close(), []);

  // 窓の大きさが変わったら、測り直して、全体表示に戻す
  useLayoutEffect(() => {
    const el = viewRef.current;
    const sync = (): void => {
      const next = measure(el);
      const cur = live.current.view;
      if (cur.w === next.w && cur.h === next.h) return;
      setView(next);
      setCustom(null);
    };
    sync();
    if (!el) return;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 図：複製した SVG を、舞台に入れる（HTML を、文字列から作らない）。大きさは、自然な大きさ
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (target.kind !== 'svg' || !stage || !nat) return;
    const svg = target.node;
    svg.setAttribute('width', String(nat.w));
    svg.setAttribute('height', String(nat.h));
    svg.style.maxWidth = 'none';
    svg.style.display = 'block';
    if (svg.parentElement !== stage) stage.replaceChildren(svg);
  }, [target, nat]);

  /** 倍率を変える（cursor は、窓の中心からの位置。既定は、中心） */
  const zoomTo = useCallback((scale: number, cursor: Point = { x: 0, y: 0 }): void => {
    const l = live.current;
    if (!l.nat) return;
    setCustom(zoomAt(l.pose, l.nat, l.view, l.fit, scale, cursor));
  }, []);
  const toFit = useCallback((): void => setCustom(null), []);
  const cursorOf = useCallback((p: Point): Point => {
    const r = viewRef.current?.getBoundingClientRect();
    const l = live.current.view;
    return { x: p.x - ((r?.left ?? 0) + l.w / 2), y: p.y - ((r?.top ?? 0) + l.h / 2) };
  }, []);

  // ホイールでズーム（カーソルを中心に）。ページのスクロールを止めるので、passive にしない
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      zoomTo(
        live.current.pose.scale * wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey),
        cursorOf({ x: e.clientX, y: e.clientY }),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomTo, cursorOf]);

  // キー：＋／−／0（全体表示）。Esc は、`<dialog>` が閉じる
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') zoomTo(live.current.pose.scale * ZOOM_STEP);
      else if (e.key === '-' || e.key === '_') zoomTo(live.current.pose.scale / ZOOM_STEP);
      else if (e.key === '0') toFit();
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [zoomTo, toFit]);

  const pointer = useZoomPointer({ live, view: viewRef, setPose: setCustom, onBackgroundPress: closeDialog });

  const pct = Math.round(pose.scale * 100);
  const transform = `translate(-50%, -50%) translate(${pose.x}px, ${pose.y}px) scale(${pose.scale})`;
  return (
    <>
      <div
        ref={viewRef}
        className={`zv-view${pointer.panning ? ' panning' : ''}${atFit ? '' : ' zoomed'}`}
        onPointerDown={pointer.onPointerDown}
        onPointerMove={pointer.onPointerMove}
        onPointerUp={pointer.onPointerUp}
        onPointerCancel={pointer.onPointerCancel}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: ダブルクリックで、全体表示 ↔ 等倍（キーボードは、0 と、ボタン） */}
        <div
          ref={stageRef}
          className={`zv-stage ${target.kind}`}
          data-testid="zoom-stage"
          style={nat ? { width: nat.w, height: nat.h, transform } : { visibility: 'hidden' }}
          onDoubleClick={(e) =>
            zoomTo(toggleScale(live.current.pose.scale, live.current.fit), cursorOf({ x: e.clientX, y: e.clientY }))
          }
        >
          {target.kind === 'image' ? (
            <img
              alt={target.alt}
              src={target.src}
              draggable={false}
              onLoad={(e) => setImageSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            />
          ) : null}
        </div>
      </div>
      <div className="zv-tools" role="toolbar" aria-label="拡大表示の操作">
        <button
          type="button"
          aria-label="ズームアウト"
          title="ズームアウト（−）"
          disabled={atFit}
          onClick={() => zoomTo(pose.scale / ZOOM_STEP)}
        >
          <ToolIcon d={ICON_OUT} />
        </button>
        <span className="zv-pct" title="ズーム倍率（等倍が 100%）">
          {pct}%
        </span>
        <button
          type="button"
          aria-label="ズームイン"
          title="ズームイン（＋）"
          disabled={atMax}
          onClick={() => zoomTo(pose.scale * ZOOM_STEP)}
        >
          <ToolIcon d={ICON_IN} />
        </button>
        <button type="button" aria-label="全体に合わせる" title="全体に合わせる（0）" disabled={atFit} onClick={toFit}>
          <ToolIcon d={ICON_FIT} />
        </button>
        <button
          type="button"
          className="text"
          aria-label="100%"
          title="等倍（100%）"
          disabled={atActual || fit > 1 + EPS}
          onClick={() => zoomTo(1)}
        >
          100%
        </button>
        <button type="button" aria-label="閉じる" title="閉じる（Esc）" onClick={closeDialog}>
          <ToolIcon d={ICON_CLOSE} />
        </button>
      </div>
    </>
  );
}

export function ZoomViewer({ target, onClose }: { readonly target: Zoomed; readonly onClose: () => void }) {
  return (
    <Dialog className="zoom-dialog" label="拡大表示" onClose={onClose}>
      <ZoomStage target={target} />
    </Dialog>
  );
}

/** 画面に 1 つ置く：どの Markdown の画像・図からも、ここで開く */
export function ZoomHost() {
  const zoomed = useZoom((s) => s.zoomed);
  const close = useZoom((s) => s.close);
  return zoomed ? <ZoomViewer target={zoomed} onClose={close} /> : null;
}

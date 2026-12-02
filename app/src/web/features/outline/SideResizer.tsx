// 左の一覧の幅を変える取っ手（一覧の右端の線の上）：ドラッグ・左右の矢印キー（24px ずつ）・ダブルクリック（既定の幅）。幅は、localStorage に覚える。
// **狭めすぎると畳まれる**：ドラッグで 140px 未満まで狭めて離すと、一覧を畳む（細いレールへ）。ドラッグ中は、取っ手が琥珀色になり、「離すと畳まれます」と出る（`aria-valuetext` にも。色だけにしない）。
// 畳んだあと、開き直すと、ドラッグを始めたときの幅に戻る（畳む直前の幅を、保つ）。矢印キーでは、畳まない（下限で止まる：畳むのは、見出しの「畳む」ボタン）。
import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store/context';
import { useOutlineLayoutStore, useSideWidth } from './outline-layout';
import { dragOutcome, SIDE_DEFAULT, SIDE_MIN, steppedSide } from './side-width';

export const COLLAPSE_NOTE = '離すと畳まれます';

export function SideResizer() {
  const appStore = useAppStore();
  const layout = useOutlineLayoutStore();
  const { width, max } = useSideWidth();
  const [dragging, setDragging] = useState(false);
  const [willCollapse, setWillCollapse] = useState(false); // ドラッグ中：離すと畳む
  const startWidth = useRef(width); // ドラッグを始めたときの幅（畳んだあと、開き直すと、この幅）
  const collapseOnRelease = useRef(false);

  // ドラッグの間、全体を、選択できない・左右リサイズのカーソルにする
  useEffect(() => {
    document.body.classList.toggle('resizing', dragging);
    return () => document.body.classList.remove('resizing');
  }, [dragging]);

  return (
    // biome-ignore lint/a11y/useSemanticElements: 縦の分割線（ARIA の separator）。<hr> は、フォーカスを受けられない
    <div
      className={['side-resizer', dragging ? 'drag' : '', willCollapse ? 'willfold' : ''].filter(Boolean).join(' ')}
      role="separator"
      aria-orientation="vertical"
      aria-label="左の一覧の幅（ドラッグ、または左右の矢印キーで変える。ダブルクリックで、もとの幅。狭めすぎて離すと、畳む）"
      title="ドラッグで、左の一覧の幅を変える（ダブルクリックで、もとの幅。狭めすぎて離すと、畳む）"
      tabIndex={0}
      aria-valuemin={SIDE_MIN}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={willCollapse ? `${width}px。${COLLAPSE_NOTE}` : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return; // 左ボタン（またはタッチ・ペン）だけ
        e.currentTarget.setPointerCapture(e.pointerId);
        startWidth.current = width;
        collapseOnRelease.current = false;
        setDragging(true);
        e.currentTarget.focus({ preventScroll: true }); // 矢印キーで、続けて調整できるように
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        // 一覧は、取っ手の左隣：ポインターの、一覧の左端からの位置が、幅
        const left = e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
        const outcome = dragOutcome(e.clientX - left, max);
        collapseOnRelease.current = outcome.collapse;
        setWillCollapse(outcome.collapse);
        layout.getState().setWidth(outcome.width, { save: false });
      }}
      // ドラッグの終わり（離す・取り消し・取り込みを失う、のどれでも）。ここで、必ず、元に戻して、保存する
      onLostPointerCapture={() => {
        setDragging(false);
        setWillCollapse(false);
        const state = layout.getState();
        if (collapseOnRelease.current) {
          collapseOnRelease.current = false;
          state.setWidth(startWidth.current); // 畳む直前の幅を残す（狭めている途中の幅ではなく）
          state.focusAfterSwitch('rail');
          appStore.getState().toggleSidebar();
          return;
        }
        state.persistWidth();
      }}
      onDoubleClick={() => layout.getState().setWidth(SIDE_DEFAULT)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        layout.getState().setWidth(steppedSide(width, e.key, max));
      }}
    />
  );
}

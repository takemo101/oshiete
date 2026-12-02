// 「質問の一覧」を、ストアにつなぐ。広い画面は、左に固定（`OutlineSidebar`：幅を取っ手で変えられる・畳むと細いレール）。狭い画面は、ドロワー（`OutlineDrawer`）。
import { useEffect, useRef } from 'react';
import { useApp, useAppStore } from '../../store/context';
import { editable } from '../../store/derive';
import { currentQuestion } from '../../store/navigation';
import { Dialog } from '../dialog/Dialog';
import { Outline } from './Outline';
import { OutlineRail } from './OutlineRail';
import { useOutlineLayout, useOutlineLayoutStore, useSideWidth } from './outline-layout';
import { SideResizer } from './SideResizer';

/** 畳み・開きの直後に、焦点を、相手のボタンへ移す（取っ手・ボタンを押した人が、キーボードで続けられるように） */
function useFocusAfterSwitch(target: 'rail' | 'panel', button: React.RefObject<HTMLButtonElement | null>): void {
  const layout = useOutlineLayoutStore();
  useEffect(() => {
    if (layout.getState().takeFocus(target)) button.current?.focus({ preventScroll: true });
  }, [layout, target, button]);
}

function ConnectedOutline({ collapsible = false }: { readonly collapsible?: boolean }) {
  const store = useAppStore();
  const layout = useOutlineLayoutStore();
  const groups = useApp((s) => s.outline);
  const numbers = useApp((s) => s.numbers);
  const sheet = useApp((s) => s.sheet);
  const screen = useApp((s) => s.screen);
  const fresh = useApp((s) => s.fresh);
  const progress = useApp((s) => s.progress);
  const collapsed = useOutlineLayout((s) => s.collapsed);
  const current = useApp(currentQuestion);
  const canEdit = useApp(editable);
  const collapseButton = useRef<HTMLButtonElement>(null);
  useFocusAfterSwitch('panel', collapseButton);
  return (
    <Outline
      groups={groups}
      numbers={numbers}
      sheet={sheet}
      current={current}
      screen={screen}
      fresh={fresh}
      progress={progress}
      collapsed={collapsed}
      onToggleSection={(id) => layout.getState().toggleSection(id)}
      {...(collapsible
        ? {
            collapseButton,
            onCollapse: () => {
              layout.getState().focusAfterSwitch('rail');
              store.getState().toggleSidebar();
            },
          }
        : {})}
      onJump={(id) => store.getState().jumpTo(id)}
      {...(canEdit ? { onIntro: () => store.getState().goToIntro() } : {})}
      onReview={() => store.getState().goToReview()}
    />
  );
}

function ConnectedRail() {
  const store = useAppStore();
  const layout = useOutlineLayoutStore();
  const groups = useApp((s) => s.outline);
  const numbers = useApp((s) => s.numbers);
  const sheet = useApp((s) => s.sheet);
  const fresh = useApp((s) => s.fresh);
  const current = useApp(currentQuestion);
  const openButton = useRef<HTMLButtonElement>(null);
  useFocusAfterSwitch('rail', openButton);
  return (
    <OutlineRail
      groups={groups}
      numbers={numbers}
      sheet={sheet}
      current={current}
      fresh={fresh}
      openButton={openButton}
      onOpen={() => {
        layout.getState().focusAfterSwitch('panel');
        store.getState().toggleSidebar();
      }}
      onJump={(id) => store.getState().jumpTo(id)}
    />
  );
}

/** 広い画面：左に固定。本文とは別に、スクロールする。開いているときは、幅を変えられる。畳んでいるときは、細いレール */
export function OutlineSidebar() {
  const open = useApp((s) => s.outlineOpen);
  const { width } = useSideWidth();
  if (!open) {
    return (
      <div className="outline-col" data-mode="rail">
        <aside className="outline-side" id="outline" aria-label="質問の進み具合（細い表示）">
          <ConnectedRail />
        </aside>
      </div>
    );
  }
  return (
    <div className="outline-col" data-mode="open" style={{ width }}>
      <aside className="outline-side" id="outline" aria-label="質問の一覧">
        <ConnectedOutline collapsible />
      </aside>
      <SideResizer />
    </div>
  );
}

/** 狭い画面：ヘッダのボタンで開く。Esc・外側のクリックで閉じる */
export function OutlineDrawer() {
  const store = useAppStore();
  const open = useApp((s) => s.drawerOpen);
  if (!open) return null;
  return (
    <Dialog className="drawer" label="質問の一覧" onClose={() => store.getState().closeDrawer()}>
      <div className="drawer-head">
        <span className="drawer-title">質問の一覧</span>
        <button type="button" className="btn ghost sm" onClick={() => store.getState().closeDrawer()}>
          閉じる
        </button>
      </div>
      <div id="outline">
        <ConnectedOutline />
      </div>
    </Dialog>
  );
}

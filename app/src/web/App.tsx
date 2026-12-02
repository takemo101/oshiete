// 画面の全体：ヘッダ・左の「質問の一覧」・本文（導入／ページ／確認／完了／待機）・フッタ・トースト・ダイアログ。
import { useLayoutEffect, useRef, useState } from 'react';
import { Banners } from './features/chrome/Banners';
import { Footer } from './features/chrome/Footer';
import { Header } from './features/chrome/Header';
import { Toast } from './features/chrome/Toast';
import { useWideScreen } from './features/chrome/use-wide-screen';
import { OverlayHost } from './features/dialog/OverlayHost';
import { OutlineDrawer, OutlineSidebar } from './features/outline/OutlinePanel';
import { createOutlineLayout, OutlineLayoutProvider, useSideWidth } from './features/outline/outline-layout';
import { RAIL_WIDTH } from './features/outline/side-width';
import type { PickRegistry } from './features/question/pick-shortcuts';
import { PickShortcutsProvider } from './features/question/pick-shortcuts';
import { DoneScreen } from './features/screens/DoneScreen';
import { IntroScreen } from './features/screens/IntroScreen';
import { PageScreen } from './features/screens/PageScreen';
import { usePageKeys } from './features/screens/page-keys';
import { ReviewScreen } from './features/screens/ReviewScreen';
import { useFocusRequests } from './features/screens/use-focus-requests';
import { WaitScreen } from './features/screens/WaitScreen';
import { createMemoryPreferenceStore, type PreferenceStore } from './persistence/ui-preferences';
import { useApp, useAppStore } from './store/context';
import { pageHasCompare, type Screen } from './store/navigation';

const SCREENS: Readonly<Record<Screen, () => React.JSX.Element>> = {
  intro: IntroScreen,
  page: PageScreen,
  review: ReviewScreen,
  done: DoneScreen,
  wait: WaitScreen,
};

/** 左の一覧の幅・畳んだ節を覚える `preferences`（`oshiete:ui:v1`）。渡さなければ、このページの間だけ */
export function App({ preferences }: { readonly preferences?: PreferenceStore }) {
  const store = useAppStore();
  const [layout] = useState(() =>
    createOutlineLayout(preferences ?? createMemoryPreferenceStore(), store.getState().survey.id),
  );
  return (
    <OutlineLayoutProvider store={layout}>
      <AppFrame />
    </OutlineLayoutProvider>
  );
}

function AppFrame() {
  const store = useAppStore();
  const [registry] = useState<PickRegistry>(() => new Map());
  const main = useRef<HTMLElement>(null);
  const wide = useWideScreen();
  const screen = useApp((s) => s.screen);
  const layout = useApp((s) => s.survey.layout);
  const outlineOpen = useApp((s) => s.outlineOpen);
  const drawerOpen = useApp((s) => s.drawerOpen);
  const wideColumn = useApp(pageHasCompare); // 比べる画面（compare）を含むページは、本文を広げる

  usePageKeys(registry);
  useFocusRequests(main);

  const { width: sideWidth } = useSideWidth();
  // 広い画面の左の一覧：開いている（幅は取っ手で変える）・畳んでいる（細いレール）。狭い画面は、ドロワー
  const sidebar = wide ? (outlineOpen ? 'open' : 'rail') : 'closed';
  const occupied = sidebar === 'open' ? sideWidth : sidebar === 'rail' ? RAIL_WIDTH : 0;
  // 固定のフッタが、左の一覧を避ける位置（ヘッダの高さ `--hd-h` と同じく、CSS 変数で渡す）
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--side-w', `${occupied}px`);
    return () => {
      document.documentElement.style.removeProperty('--side-w');
    };
  }, [occupied]);
  const Screen = SCREENS[screen];
  return (
    <PickShortcutsProvider registry={registry}>
      <div className="app" data-layout={layout} data-sidebar={sidebar}>
        <Header
          outlineExpanded={wide ? sidebar === 'open' : drawerOpen}
          onToggleOutline={() => (wide ? store.getState().toggleSidebar() : store.getState().openDrawer())}
        />
        <div className="shell">
          {sidebar === 'closed' ? null : <OutlineSidebar />}
          <div className="shell-col">
            <Banners />
            <main
              className="main"
              id="main"
              tabIndex={-1}
              data-screen={screen}
              data-wide={wideColumn ? '' : undefined}
              ref={main}
            >
              <Screen />
            </main>
          </div>
        </div>
        <Footer />
        <Toast />
        {wide ? null : <OutlineDrawer />}
        <OverlayHost />
      </div>
    </PickShortcutsProvider>
  );
}

// 左の「質問の一覧」の、見た目の状態：幅・畳んだ節（localStorage の `oshiete:ui:v1` に覚える）と、畳み・開きの後の焦点の行き先。
// 開く・畳む（細いレール）は、ストアの `outlineOpen`（ヘッダのボタンと同じ状態）。ここは、それ以外。
import { createContext, type ReactNode, useContext, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { invariant } from '../../../shared';
import type { PreferenceStore } from '../../persistence/ui-preferences';
import { clampSide, SIDE_DEFAULT, sideMaxFor } from './side-width';

/** 畳み・開きの後に、焦点を移す先（移したら、空に戻す） */
export type FocusTarget = 'rail' | 'panel';

export interface OutlineLayout {
  /** 覚えている幅（窓が狭いときの上限では、抑えない：`useSideWidth` が抑える） */
  readonly width: number;
  /** 畳んだ節の id */
  readonly collapsed: ReadonlySet<string>;
  readonly pendingFocus: FocusTarget | null;
  /** ドラッグ中は、保存しない（離したときに `persistWidth`） */
  setWidth(width: number, options?: { readonly save?: boolean }): void;
  persistWidth(): void;
  toggleSection(sectionId: string): void;
  focusAfterSwitch(target: FocusTarget): void;
  takeFocus(target: FocusTarget): boolean;
}

export type OutlineLayoutStore = StoreApi<OutlineLayout>;

export function createOutlineLayout(preferences: PreferenceStore, surveyId: string): OutlineLayoutStore {
  const saved = preferences.load();
  return createStore<OutlineLayout>((set, get) => ({
    width: saved.outlineWidth === undefined ? SIDE_DEFAULT : clampSide(saved.outlineWidth),
    collapsed: new Set(saved.collapsedSections?.[surveyId] ?? []),
    pendingFocus: null,
    setWidth(width, options) {
      set({ width: clampSide(width) });
      if (options?.save !== false) get().persistWidth();
    },
    persistWidth() {
      preferences.save({ ...preferences.load(), outlineWidth: get().width });
    },
    toggleSection(sectionId) {
      const collapsed = new Set(get().collapsed);
      if (!collapsed.delete(sectionId)) collapsed.add(sectionId);
      set({ collapsed });
      const prefs = preferences.load();
      preferences.save({
        ...prefs,
        collapsedSections: { ...prefs.collapsedSections, [surveyId]: [...collapsed] },
      });
    },
    focusAfterSwitch: (target) => set({ pendingFocus: target }),
    takeFocus(target) {
      if (get().pendingFocus !== target) return false;
      set({ pendingFocus: null });
      return true;
    },
  }));
}

const LayoutContext = createContext<OutlineLayoutStore | null>(null);

export function OutlineLayoutProvider({
  store,
  children,
}: {
  readonly store: OutlineLayoutStore;
  readonly children: ReactNode;
}) {
  return <LayoutContext.Provider value={store}>{children}</LayoutContext.Provider>;
}

export function useOutlineLayoutStore(): OutlineLayoutStore {
  const store = useContext(LayoutContext);
  invariant(store, 'OutlineLayoutProvider の外で、一覧の状態を使っています');
  return store;
}

export function useOutlineLayout<T>(selector: (state: OutlineLayout) => T): T {
  return useStore(useOutlineLayoutStore(), selector);
}

const subscribeViewport = (notify: () => void): (() => void) => {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
};

/** いま使う幅と、その上限：覚えている幅を、窓の上限（本文の最小幅を守る）で抑える。覚えている幅は、書き換えない */
export function useSideWidth(): { readonly width: number; readonly max: number } {
  const saved = useOutlineLayout((s) => s.width);
  const viewport = useSyncExternalStore(subscribeViewport, () => window.innerWidth);
  const max = sideMaxFor(viewport);
  return { width: Math.min(saved, max), max };
}

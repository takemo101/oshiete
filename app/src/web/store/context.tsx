// ストアを、コンポーネントの木に渡す（`useApp(selector)` で、必要な値だけを購読する）。
import { createContext, type ReactNode, useContext } from 'react';
import { useStore } from 'zustand';
import { invariant } from '../../shared';
import type { AppStore, AppStoreState } from './state';

const StoreContext = createContext<AppStore | null>(null);

export function AppStoreProvider({ store, children }: { readonly store: AppStore; readonly children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useAppStore(): AppStore {
  const store = useContext(StoreContext);
  invariant(store, 'AppStoreProvider の外で、ストアを使っています');
  return store;
}

export function useApp<T>(selector: (state: AppStoreState) => T): T {
  return useStore(useAppStore(), selector);
}

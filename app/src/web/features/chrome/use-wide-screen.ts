// 広い画面（左に「質問の一覧」を固定できる幅）か。
import { useSyncExternalStore } from 'react';

const WIDE = '(min-width: 1024px)';

const subscribe = (notify: () => void): (() => void) => {
  const query = matchMedia(WIDE);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

export const useWideScreen = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => matchMedia(WIDE).matches,
    () => true,
  );

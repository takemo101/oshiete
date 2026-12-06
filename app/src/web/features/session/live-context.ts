// 質問のコンポーネントに渡す、AI モードの窓口（`LiveContext`）。オフライン・ホスト型では null（「別の案を見たい」は、AI の往復）。
import { useMemo } from 'react';
import { useApp, useAppStore } from '../../store/context';
import { isAi } from '../../store/derive';
import type { LiveContext } from '../question/types';

export function useLiveContext(): LiveContext | null {
  const store = useAppStore();
  const live = useApp(isAi);
  const pendingMore = useApp((s) => s.link?.pendingMore ?? null);
  return useMemo(
    () =>
      live
        ? {
            pendingMore,
            requestMore: (question, count, prompt) => store.getState().requestMore(question, count, prompt),
          }
        : null,
    [live, pendingMore, store],
  );
}

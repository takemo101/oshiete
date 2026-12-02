// 質問のコンポーネントに渡す、AI モードの窓口（`LiveContext`）。オフラインでは null。
import { useMemo } from 'react';
import { useApp, useAppStore } from '../../store/context';
import type { LiveContext } from '../question/types';

export function useLiveContext(): LiveContext | null {
  const store = useAppStore();
  const live = useApp((s) => s.link !== null);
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

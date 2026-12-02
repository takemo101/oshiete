// 数字キー（1〜9）で、その番号の選択肢を選ぶ。質問のコンポーネントが、自分の「選ぶ」を登録し、ページの画面が、キーを受けて呼ぶ。
import { createContext, type ReactNode, useContext, useEffect, useRef } from 'react';
import type { QuestionId } from '../../../shared';

export type PickByIndex = (index: number) => void;
export type PickRegistry = Map<string, PickByIndex>;

const RegistryContext = createContext<PickRegistry | null>(null);

export function PickShortcutsProvider({
  registry,
  children,
}: {
  readonly registry: PickRegistry;
  readonly children: ReactNode;
}) {
  return <RegistryContext.Provider value={registry}>{children}</RegistryContext.Provider>;
}

/** 質問 `id` の「n 番目を選ぶ」を登録する（0 始まり） */
export function usePickShortcut(id: QuestionId, pick: PickByIndex): void {
  const registry = useContext(RegistryContext);
  const latest = useRef(pick);
  latest.current = pick;
  useEffect(() => {
    registry?.set(id, (index) => latest.current(index));
    return () => {
      registry?.delete(id);
    };
  }, [registry, id]);
}

// 共同回答：入るときに、名前を 1 回だけ聞く（導入の画面の、静かなカード）。表示用で、空なら「匿名」。このブラウザに覚える。
import { useEffect, useId, useRef, useState } from 'react';
import { useApp, useAppStore } from '../../store/context';
import { editable } from '../../store/derive';
import { ANONYMOUS } from '../../store/room-name';

/**
 * 名前の入力。`commit` を呼ぶと、いまの入力を名前に決める（「はじめる」「続きから」が呼ぶ）。
 * 左の一覧・メニューなど、ほかの入口で導入を離れるときも、入れた名前は、名前に決める（入れたのに「匿名」で答え始めない）。
 */
export function useNameDraft(): readonly [string, (next: string) => void, () => void] {
  const store = useAppStore();
  const remembered = useApp((s) => s.room?.name ?? null);
  const [draft, setDraft] = useState(remembered === null || remembered === ANONYMOUS ? '' : remembered);
  const typed = useRef<string | null>(null); // 入れたが、まだ名前に決めていない値
  useEffect(
    () => () => {
      if (typed.current !== null && editable(store.getState())) store.getState().joinRoom(typed.current);
    },
    [store],
  );
  return [
    draft,
    (next) => {
      typed.current = next;
      setDraft(next);
    },
    () => {
      typed.current = null;
      store.getState().joinRoom(draft);
    },
  ];
}

export function NameCard({ value, onChange }: { readonly value: string; readonly onChange: (next: string) => void }) {
  const id = useId();
  return (
    <div className="name-card">
      <label htmlFor={id} className="name-label">
        名前（任意・表示用です）
      </label>
      <input
        id={id}
        className="txt"
        type="text"
        value={value}
        maxLength={20}
        autoComplete="nickname"
        placeholder={ANONYMOUS}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="name-hint">いっしょに答える人に、この名前で表示されます。空のままなら「{ANONYMOUS}」です。</p>
    </div>
  );
}

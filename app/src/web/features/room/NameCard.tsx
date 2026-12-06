// 共同回答：入るときに、名前を 1 回だけ聞く（導入の画面の、静かなカード）。表示用で、空なら「匿名」。このブラウザに覚える。
import { useId, useState } from 'react';
import { useApp, useAppStore } from '../../store/context';
import { ANONYMOUS } from '../../store/room-name';

/** 名前の入力。`commit` を呼ぶと、いまの入力を名前に決める（「はじめる」「続きから」が呼ぶ） */
export function useNameDraft(): readonly [string, (next: string) => void, () => void] {
  const store = useAppStore();
  const remembered = useApp((s) => s.room?.name ?? null);
  const [draft, setDraft] = useState(remembered === null || remembered === ANONYMOUS ? '' : remembered);
  return [draft, setDraft, () => store.getState().joinRoom(draft)];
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

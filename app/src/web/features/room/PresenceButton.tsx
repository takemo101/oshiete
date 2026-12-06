// 共同回答：ヘッダーの「共同回答中・いま n 人」。押すと、参加者の名前の一覧（自分に「あなた」の印）。外側のクリック・Esc で閉じる。
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../store/context';
import { participantCount, participantsOf } from '../../store/derive';

export function PresenceButton() {
  const room = useApp((s) => s.room);
  const count = useApp(participantCount);
  const people = useMemo(() => (room ? participantsOf(room) : []), [room]);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !wrap.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('click', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="menu-wrap presence" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className="hd-presence"
        aria-expanded={open}
        aria-controls="presence-list"
        onClick={() => setOpen(!open)}
      >
        共同回答中・いま {count} 人
      </button>
      <div className="menu presence-pop" id="presence-list" hidden={!open}>
        <ul aria-label="参加している人">
          {people.map((p) => (
            <li key={p.pid || 'me'} data-me={p.me ? '' : undefined}>
              <span className="presence-name">{p.name}</span>
              {p.me ? <span className="tag">あなた</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

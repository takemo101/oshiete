// カード下端のフッター：この案への意見（選ばない案でも、書ける）と、この案に立っているピンの数。どのカードも、同じ高さの帯にそろえる。
import { useEffect, useRef, useState } from 'react';
import type { Option } from '../../../shared';
import { useAutoGrow } from '../question/text';
import { blankIsEmpty, useDraft } from '../question/use-draft';

export function OptionFooter({
  questionId,
  option,
  note,
  pinCount,
  onNote,
}: {
  readonly questionId: string;
  readonly option: Option;
  /** いまの意見（なければ ''） */
  readonly note: string;
  readonly pinCount: number;
  readonly onNote: (text: string) => void;
}) {
  // 意見が入っていれば、最初から開く（読み込み・復元で入ってきたときも）
  const [opened, setOpened] = useState<boolean | null>(null);
  const open = opened ?? note !== '';
  const [draft, setDraft] = useDraft(note, blankIsEmpty);
  const grow = useAutoGrow(draft);
  const focusNext = useRef(false);
  const fieldId = `cmp-note-${questionId}-${option.id}`;

  useEffect(() => {
    if (open && focusNext.current) grow.current?.focus();
    focusNext.current = false;
  }, [open, grow]);

  return (
    <footer className="cmp-foot">
      <div className="cmp-foot-row">
        <button
          type="button"
          className="cmp-note-toggle"
          aria-expanded={open}
          aria-controls={fieldId}
          onClick={() => {
            focusNext.current = !open;
            setOpened(!open);
          }}
        >
          {open ? '－ この案への意見を閉じる' : '＋ この案への意見（選ばない案でも、書いておけます）'}
        </button>
        {pinCount > 0 ? <span className="cmp-pincount">ピン {pinCount} 件</span> : null}
      </div>
      <textarea
        id={fieldId}
        ref={grow}
        className="txt cmp-note-in"
        rows={3}
        hidden={!open}
        placeholder="この案についての意見を、書いてください"
        aria-label={`${option.label}への意見`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          onNote(blankIsEmpty(e.target.value));
        }}
      />
    </footer>
  );
}

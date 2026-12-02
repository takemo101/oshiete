// 自由記述（1 行・複数行）。入力中の文字は、そのまま見せる。
import { useLayoutEffect, useRef } from 'react';
import type { TextQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import { useInvalidNote } from './invalid-note';
import type { QuestionViewProps } from './types';
import { useDraft } from './use-draft';

const INPUT_MODE = { tel: 'tel', email: 'email', url: 'url', text: undefined } as const;

/** 内容に合わせて、高さを伸ばす */
export function useAutoGrow(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 文字が変わるたびに、高さを測り直す
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight) el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return ref;
}

export function TextView({ question: q, answer, actions }: QuestionViewProps<TextQuestion>) {
  const [draft, setDraft] = useDraft(typeof answer?.value === 'string' ? answer.value : '');
  const grow = useAutoGrow(draft);
  const { inputProps, note } = useInvalidNote(q, answer);
  const change = (text: string) => {
    setDraft(text);
    actions.setValue(text === '' ? undefined : text);
  };
  const common = {
    className: 'txt',
    'aria-labelledby': titleIdOf(q.id),
    placeholder: q.placeholder,
    maxLength: q.maxLength,
    autoComplete: 'off',
    value: draft,
    ...inputProps,
  } as const;
  const type = q.inputType ?? 'text';
  return (
    <div className="text-wrap">
      {q.multiline ? (
        <textarea {...common} ref={grow} rows={4} onChange={(e) => change(e.target.value)} />
      ) : (
        <input {...common} type={type} inputMode={INPUT_MODE[type]} onChange={(e) => change(e.target.value)} />
      )}
      {q.maxLength ? (
        <div className="count" aria-hidden="true">
          {draft.length} / {q.maxLength}
        </div>
      ) : null}
      {note}
    </div>
  );
}

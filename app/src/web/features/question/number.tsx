// 数値。「1.」「-」のような入力の途中も、消さない（下書きを持つ）。
import type { NumberQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import { useInvalidNote } from './invalid-note';
import type { QuestionViewProps } from './types';
import { useDraft } from './use-draft';

const rangeHint = (q: NumberQuestion): string | null => {
  if (q.min === undefined && q.max === undefined) return null;
  return `${q.min ?? ''} 〜 ${q.max ?? ''}${q.unit ? ` ${q.unit}` : ''} の範囲で入力してください`;
};

/** 入力の文字 → 数値（数値でなければ undefined） */
export const numberOf = (text: string): number | undefined => {
  if (text === '') return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
};

export function NumberView({ question: q, answer, actions }: QuestionViewProps<NumberQuestion>) {
  const external = typeof answer?.value === 'number' ? String(answer.value) : '';
  const [draft, setDraft] = useDraft(external, (d) => {
    const n = numberOf(d);
    return n === undefined ? '' : String(n);
  });
  const hint = rangeHint(q);
  const { inputProps, note } = useInvalidNote(q, answer);
  return (
    <div className="number-wrap">
      <div className="num-row">
        <input
          type="number"
          className="txt num"
          inputMode="decimal"
          aria-labelledby={titleIdOf(q.id)}
          min={q.min}
          max={q.max}
          step={q.step ?? 'any'}
          value={draft}
          {...inputProps}
          onChange={(e) => {
            setDraft(e.target.value);
            actions.setValue(numberOf(e.target.value));
          }}
        />
        {q.unit ? <span className="unit">{q.unit}</span> : null}
      </div>
      {note ?? (hint ? <div className="hint">{hint}</div> : null)}
    </div>
  );
}

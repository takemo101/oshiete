import { boldLines } from '../../answers/lines';
import type { Answer } from '../../answers/types';
import { isFiniteNumber } from '../../json';
import { IssueCollector } from '../issues';
import type { NumberQuestion } from '../types';
import { numberField, stringField } from './fields';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { readingSeconds } from './timing';

/** 範囲の言い方（下限・上限の、あるほうだけ） */
function rangeMessage(q: NumberQuestion): string {
  const { min, max } = q;
  const unit = q.unit ? ` ${q.unit}` : '';
  if (typeof min === 'number' && typeof max === 'number') return `${min}〜${max}${unit} の範囲で入力してください`;
  if (typeof min === 'number') return `${min}${unit} 以上で入力してください`;
  return `${max}${unit} 以下で入力してください`;
}

function invalidReason(q: NumberQuestion, a: Answer | undefined): string | null {
  const v = a?.value;
  if (!isFiniteNumber(v)) return null;
  return (typeof q.min === 'number' && v < q.min) || (typeof q.max === 'number' && v > q.max) ? rangeMessage(q) : null;
}

export const numberKind: QuestionKind<NumberQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: false,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const min = numberField(raw, 'min', at, e);
    const max = numberField(raw, 'max', at, e);
    const step = numberField(raw, 'step', at, e);
    return e.finish<NumberQuestion>(() => ({ ...common, type: 'number', unit: stringField(raw.unit), min, max, step }));
  },

  stateOf(q, a) {
    if (!isFiniteNumber(a?.value)) return 'empty';
    return invalidReason(q, a) === null ? 'complete' : 'partial';
  },
  invalidReason,
  reasonOf: (q, a) => invalidReason(q, a) ?? rangeMessage(q),
  textOf: (q, a) => String(a?.value) + (q.unit ? ` ${q.unit}` : ''),
  clean: (_q, a) => a.value ?? '',
  fits: (_q, value) => typeof value === 'number',
  extras: () => NO_EXTRAS,
  markdown: (_q, e) => (e.status === 'answered' || e.status === 'partial' ? boldLines(e) : null),
  view: (q, e) =>
    hasValue(e) && isFiniteNumber(e.value)
      ? { kind: 'scalar', text: String(e.value), unit: q.unit || undefined }
      : null,
  seconds: (q) => 15 + readingSeconds(q),
};

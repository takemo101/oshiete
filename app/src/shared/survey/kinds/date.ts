import { boldLines } from '../../answers/lines';
import { isString } from '../../json';
import { IssueCollector } from '../issues';
import type { DateQuestion } from '../types';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { readingSeconds } from './timing';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** 「2025年4月1日（火）」。実在しない日付は、入力のまま（時刻・タイムゾーンに依らない） */
function readableDate(iso: string): string {
  const [y = 0, m = 0, d = 0] = iso.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return iso;
  return `${y}年${m}月${d}日（${WEEKDAYS[at.getUTCDay()]}）`;
}

export const dateKind: QuestionKind<DateQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: false,

  parse: (_raw, common, _at, warnings) =>
    new IssueCollector(warnings).finish<DateQuestion>(() => ({ ...common, type: 'date' })),

  stateOf: (_q, a) => (isString(a?.value) && ISO_DATE.test(a.value) ? 'complete' : 'empty'),
  reasonOf: () => '入力が途中です',
  textOf: (_q, a) => String(a?.value ?? '').trim(),
  clean: (_q, a) => a.value ?? '',
  fits: (_q, value) => isString(value),
  extras: () => NO_EXTRAS,
  markdown: (_q, e) => (e.status === 'answered' || e.status === 'partial' ? boldLines(e) : null),
  view(_q, e) {
    const text = isString(e.value) ? e.value.trim() : '';
    return hasValue(e) && text ? { kind: 'scalar', text: readableDate(text), unit: undefined } : null;
  },
  seconds: (q) => 10 + readingSeconds(q),
};

import { boldLines } from '../../answers/lines';
import { isString } from '../../json';
import { IssueCollector } from '../issues';
import type { DateQuestion } from '../types';
import { NO_EXTRAS, type QuestionKind } from './kind';
import { readingSeconds } from './timing';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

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
  seconds: (q) => 10 + readingSeconds(q),
};

import type { Answer } from '../../answers/types';
import { asList, isInteger, isString } from '../../json';
import { IssueCollector } from '../issues';
import type { ListQuestion } from '../types';
import { integerField, stringField } from './fields';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { readingSeconds } from './timing';

/** 空でない項目だけ（前後の空白は除く） */
const items = (a: Answer | undefined): string[] =>
  (asList(a?.value) ?? [])
    .filter(isString)
    .filter((x) => x.trim())
    .map((x) => x.trim());

export const listKind: QuestionKind<ListQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: false,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const min = integerField(raw, 'min', at, e);
    integerField(raw, 'max', at, e);
    return e.finish<ListQuestion>(() => ({
      ...common,
      type: 'list',
      min,
      max: isInteger(raw.max) ? raw.max : 10,
      placeholder: stringField(raw.placeholder),
    }));
  },

  stateOf(q, a) {
    if (!Array.isArray(a?.value)) return 'empty';
    const n = items(a).length;
    if (!n) return 'empty';
    return n >= (q.min || 1) ? 'complete' : 'partial';
  },
  reasonOf(q, a) {
    const rest = (q.min || 1) - items(a).length;
    return rest > 0 ? `あと ${rest} 個、書いてください` : `${q.min || 1} 個以上、書いてください`;
  },
  textOf: (_q, a) =>
    items(a)
      .map((x, i) => `${i + 1}. ${x}`)
      .join('\n'),
  clean: (_q, a) => items(a),
  fits: (_q, value) => Array.isArray(value) && value.every(isString),
  extras: () => NO_EXTRAS,
  markdown: (_q, e) => (e.status === 'answered' || e.status === 'partial' ? (e.text ?? '').split('\n') : null),
  view(_q, e) {
    const list = hasValue(e) ? (asList(e.value) ?? []).filter(isString) : [];
    return list.length > 0 ? { kind: 'list', items: list } : null;
  },
  seconds: (q) => 60 + readingSeconds(q),
};

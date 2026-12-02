import { checkLine } from '../../answers/lines';
import type { Answer, AnswerEntry, ValueState } from '../../answers/types';
import { isString, pick } from '../../json';
import { IssueCollector } from '../issues';
import type { Option, SingleQuestion, YesNoQuestion } from '../types';
import { NO_EXTRAS, type QuestionKind } from './kind';
import { optionIds, otherText, parseAllowOther, parseOptions, parseRecommendation } from './options';
import { readingSeconds } from './timing';

/** single と yesno は、選び方が同じ（yesno は、選択肢が固定の single） */
export type ChoiceQuestion = SingleQuestion | YesNoQuestion;

export const choiceState = (q: ChoiceQuestion, a: Answer | undefined): ValueState => {
  const v: unknown = a?.value;
  if (!isString(v)) return 'empty';
  const o = q.options.find((x) => x.id === v);
  if (!o) return 'empty';
  return o.other && !otherText(a) ? 'partial' : 'complete';
};

export const choiceText = (q: ChoiceQuestion, a: Answer | undefined): string => {
  const o = q.options.find((x) => x.id === a?.value);
  if (!o) return '';
  const other = otherText(a);
  return o.other ? o.label + (other ? `：${other}` : '') : o.label;
};

/** 選択肢のチェックリスト（single・yesno・multi が共有する。選んだ id は、`e.value` の文字列か配列） */
export const choiceMarkdown = (q: { readonly options: readonly Option[] }, e: AnswerEntry): string[] | null => {
  if (e.status !== 'answered' && e.status !== 'partial') return null;
  const chosen = new Set<unknown>(Array.isArray(e.value) ? e.value : [e.value]);
  return q.options.map((o) => {
    const on = chosen.has(o.id);
    const text = o.other && on && e.other ? `${o.label}：${e.other}` : o.label;
    return checkLine(on, text);
  });
};

export const singleKind: QuestionKind<SingleQuestion> = {
  answerable: true,
  recommendable: true,
  commentByDefault: true,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const options: Option[] = parseOptions(raw.options, at, 'options', [2, 30], e);
    parseAllowOther(raw, options, at, e);
    const recommendation = parseRecommendation(raw, options, at, e);
    const style = pick(raw.style, ['cards', 'list', 'dropdown'] as const);
    if (raw.style !== undefined && raw.style !== null && style === undefined)
      e.error(`${at}.style`, 'cards / list / dropdown');
    return e.finish<SingleQuestion>(() => ({ ...common, type: 'single', options, style, ...recommendation }));
  },
  stateOf: choiceState,
  reasonOf: () => '「その他」の内容を書いてください',
  textOf: choiceText,
  clean: (_q, a) => a.value ?? '',
  fits: (q, value) => isString(value) && optionIds(q.options).has(value),
  extras: () => NO_EXTRAS,
  markdown: choiceMarkdown,
  seconds: (q) => 15 + readingSeconds(q),
};

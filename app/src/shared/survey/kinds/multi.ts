import type { Answer, AnswerValue, ValueState } from '../../answers/types';
import { asList, isString, pick } from '../../json';
import { IssueCollector } from '../issues';
import type { MultiQuestion, Option } from '../types';
import { integerField } from './fields';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { optionIds, otherText, parseAllowOther, parseOptions, parseRecommendation } from './options';
import { choiceMarkdown } from './single';
import { readingSeconds } from './timing';

/** 回答の値のうち、選択肢にある id だけ（選んだ順）。状態・理由・文字・書き出す値は、すべてこれから作る */
const chosenIds = (q: MultiQuestion, a: Answer | undefined): readonly string[] => {
  const ids = optionIds(q.options);
  return (asList(a?.value) ?? []).filter(isString).filter((x) => ids.has(x));
};

export const multiKind: QuestionKind<MultiQuestion> = {
  answerable: true,
  recommendable: true,
  commentByDefault: true,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const options: Option[] = parseOptions(raw.options, at, 'options', [2, 30], e);
    parseAllowOther(raw, options, at, e);
    const min = integerField(raw, 'min', at, e);
    const max = integerField(raw, 'max', at, e);
    if (min !== undefined && max !== undefined && min > max) e.error(at, 'min が max より大きいです');
    if (max !== undefined && max > options.length) warnings.warn(`${at}.max`, '選択肢の数より大きいです');
    const recommendation = parseRecommendation(raw, options, at, e);
    const style = pick(raw.style, ['cards', 'list', 'dropdown'] as const);
    if (raw.style !== undefined && raw.style !== null && style === undefined)
      e.error(`${at}.style`, 'cards / list / dropdown');
    else if (style === 'dropdown') e.error(`${at}.style`, 'multi では dropdown は使えません');
    return e.finish<MultiQuestion>(() => ({ ...common, type: 'multi', options, min, max, ...recommendation }));
  },

  stateOf(q, a): ValueState {
    const ok = chosenIds(q, a);
    if (!ok.length) return 'empty';
    if (ok.some((x) => q.options.find((o) => o.id === x)?.other) && !otherText(a)) return 'partial';
    if (q.min != null && ok.length < q.min) return 'partial';
    if (q.max != null && ok.length > q.max) return 'partial';
    return 'complete';
  },
  reasonOf(q, a) {
    const n = chosenIds(q, a).length;
    if (q.min != null && n < q.min) return `${q.min} 個以上、選んでください`;
    if (q.max != null && n > q.max) return `${q.max} 個まで選べます`;
    return '「その他」の内容を書いてください';
  },
  textOf(q, a) {
    const other = otherText(a);
    return chosenIds(q, a)
      .map((x) => {
        const o = q.options.find((y) => y.id === x);
        if (!o) return x;
        return o.other && other ? `${o.label}：${other}` : o.label;
      })
      .join('、');
  },
  clean: (q, a): AnswerValue => chosenIds(q, a),
  fits: (q, value) => {
    const ids = optionIds(q.options);
    return Array.isArray(value) && value.every((x) => ids.has(x));
  },
  extras: () => NO_EXTRAS,
  markdown: choiceMarkdown,
  view(q, e) {
    if (!hasValue(e)) return null;
    const items = (asList(e.value) ?? []).flatMap((id) => {
      const o = q.options.find((x) => x.id === id);
      return o ? [{ label: o.label, other: o.other === true }] : [];
    });
    if (items.length === 0) return null;
    return { kind: 'chips', items, multiple: true, other: items.some((i) => i.other) && e.other ? e.other : undefined };
  },
  seconds: (q) => 25 + readingSeconds(q),
};

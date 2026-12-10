import { labelOf } from '../../answers/lines';
import type { Answer } from '../../answers/types';
import { asList, isInteger, isString } from '../../json';
import { IssueCollector } from '../issues';
import type { RankQuestion } from '../types';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { optionIds, parseOptions } from './options';
import { readingSeconds } from './timing';

/** 選択肢にある id だけを、重複なしで、順位の順に */
const ranked = (q: RankQuestion, a: Answer | undefined): readonly string[] => {
  const ids = optionIds(q.options);
  const list = (asList(a?.value) ?? []).filter(isString);
  return list.filter((x, i) => ids.has(x) && list.indexOf(x) === i);
};

export const rankKind: QuestionKind<RankQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: true,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const options = parseOptions(raw.options, at, 'options', [2, 20], e);
    const top = raw.top;
    if (top !== undefined && top !== null && (!isInteger(top) || top < 1 || top > options.length)) {
      e.error(`${at}.top`, '1 以上、選択肢の数以下の整数');
    }
    return e.finish<RankQuestion>(() => ({ ...common, type: 'rank', options, top: isInteger(top) ? top : undefined }));
  },

  stateOf(q, a) {
    const ok = ranked(q, a);
    if (!ok.length) return 'empty';
    return ok.length >= (q.top || q.options.length) ? 'complete' : 'partial';
  },
  reasonOf(q, a) {
    const top = q.top || q.options.length;
    return `あと ${Math.max(1, top - ranked(q, a).length)} 個、順位をつけてください（上位 ${top} 個）`;
  },
  textOf(q, a) {
    return ranked(q, a)
      .map((x, i) => `${i + 1}. ${labelOf(q.options, x)}`)
      .join('\n');
  },
  clean: (q, a) => ranked(q, a),
  fits: (q, value) => {
    const ids = optionIds(q.options);
    return Array.isArray(value) && value.every((x) => ids.has(x));
  },
  extras: () => NO_EXTRAS,
  markdown(q, e) {
    if (e.status !== 'answered' && e.status !== 'partial') return null;
    const order = Array.isArray(e.value) ? e.value : [];
    const lines = order.map((id, i) => `${i + 1}. ${labelOf(q.options, id)}`);
    const rest = q.options.filter((o) => !order.includes(o.id)).map((o) => o.label);
    if (rest.length) lines.push('', `（順位をつけなかった項目：${rest.join('、')}）`);
    return lines;
  },
  view(q, e) {
    if (!hasValue(e)) return null;
    const ids = (asList(e.value) ?? []).filter(isString).filter((id, i, all) => all.indexOf(id) === i);
    const order = ids.filter((id) => q.options.some((o) => o.id === id));
    if (order.length === 0) return null;
    return {
      kind: 'ranking',
      ranked: order.map((id) => labelOf(q.options, id)),
      rest: q.options.filter((o) => !order.includes(o.id)).map((o) => o.label),
    };
  },
  seconds: (q) => 45 + readingSeconds(q),
};

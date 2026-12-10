import { SWATCH_COUNT } from '../../answers/view';
import { isInteger, isObject, isString } from '../../json';
import { IssueCollector } from '../issues';
import type { AllocateQuestion } from '../types';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { parseOptions } from './options';
import { readingSeconds } from './timing';

/** 案ごとの配分（0 より大きいものだけ）。状態・理由・文字・書き出す値は、すべてこれから作る */
const shares = (q: AllocateQuestion, v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!isObject(v)) return out;
  for (const o of q.options) {
    const n = v[o.id];
    if (typeof n === 'number' && n > 0) out[o.id] = n;
  }
  return out;
};

const totalOf = (v: Readonly<Record<string, number>>): number => Object.values(v).reduce((sum, n) => sum + n, 0);

export const allocateKind: QuestionKind<AllocateQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: true,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const options = parseOptions(raw.options, at, 'options', [2, 12], e);
    const total = raw.total === undefined || raw.total === null ? 100 : raw.total;
    const step = raw.step === undefined || raw.step === null ? 5 : raw.step;
    if (!isInteger(total) || total < 1) e.error(`${at}.total`, '1 以上の整数');
    if (!isInteger(step) || step < 1 || (isInteger(total) && step > total))
      e.error(`${at}.step`, '1 以上、total 以下の整数');
    else if (isInteger(total) && total % step !== 0)
      e.error(`${at}.step`, `total（${total}）を割り切れる値にしてください`);
    return e.finish<AllocateQuestion>(() => ({
      ...common,
      type: 'allocate',
      options,
      total: isInteger(total) ? total : 100,
      step: isInteger(step) ? step : 5,
      unit: isString(raw.unit) ? raw.unit : '%',
    }));
  },

  stateOf(q, a) {
    const sum = totalOf(shares(q, a?.value));
    if (sum === 0) return 'empty';
    return sum === q.total ? 'complete' : 'partial';
  },
  reasonOf(q, a) {
    return `合計を ${q.total}${q.unit}にしてください（いま ${totalOf(shares(q, a?.value))}${q.unit}）`;
  },
  textOf(q, a) {
    const v = shares(q, a?.value);
    return q.options
      .filter((o) => o.id in v)
      .map((o) => `${o.label}：${v[o.id]}${q.unit}`)
      .join('\n');
  },
  clean: (q, a) => shares(q, a.value),
  fits: (_q, value) => isObject(value),
  extras: () => NO_EXTRAS,
  markdown(q, e) {
    if (e.status !== 'answered' && e.status !== 'partial') return null;
    const v = isObject(e.value) ? e.value : {};
    return q.options.map((o) => `- ${o.label}：${v[o.id] || 0}${q.unit}`);
  },
  view(q, e) {
    if (!hasValue(e)) return null;
    const v = shares(q, e.value);
    const sum = totalOf(v);
    if (sum === 0) return null;
    const whole = Math.max(q.total, sum);
    return {
      kind: 'shares',
      unit: q.unit,
      total: q.total,
      sum,
      items: q.options.map((o, i) => ({
        label: o.label,
        swatch: i % SWATCH_COUNT,
        value: v[o.id] ?? 0,
        ratio: (v[o.id] ?? 0) / whole,
      })),
    };
  },
  seconds: (q) => 60 + readingSeconds(q),
};

import { asList, isInteger, isString, pick } from '../../json';
import { IssueCollector } from '../issues';
import type { ScaleQuestion } from '../types';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { readingSeconds } from './timing';

const STYLES = ['buttons', 'stars', 'slider'] as const;

export const scaleKind: QuestionKind<ScaleQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: true,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const min = raw.min === undefined || raw.min === null ? 1 : raw.min;
    const max = raw.max === undefined || raw.max === null ? 5 : raw.max;
    const labels = asList(raw.labels);
    let range: { min: number; max: number } | undefined;
    if (!isInteger(min) || !isInteger(max) || max <= min || max - min > 10) {
      e.error(at, 'min・max は整数で、max は min より大きく、幅は 10 まで（既定 1〜5）');
    } else {
      range = { min, max };
      if (labels && labels.length !== max - min + 1)
        e.error(`${at}.labels`, `段階の数（${max - min + 1}）と同じ長さが必要です`);
    }
    const style = pick(raw.style, STYLES);
    if (raw.style !== undefined && raw.style !== null && style === undefined)
      e.error(`${at}.style`, 'buttons / stars / slider');
    return e.finish<ScaleQuestion>(() => ({
      ...common,
      type: 'scale',
      min: range?.min ?? 1,
      max: range?.max ?? 5,
      minLabel: isString(raw.minLabel) ? raw.minLabel : undefined,
      maxLabel: isString(raw.maxLabel) ? raw.maxLabel : undefined,
      labels: labels?.map(String),
      style: style ?? 'buttons',
    }));
  },

  stateOf: (q, a) => (isInteger(a?.value) && a.value >= q.min && a.value <= q.max ? 'complete' : 'empty'),
  reasonOf: () => '入力が途中です',
  textOf(q, a) {
    const v = a?.value;
    if (!isInteger(v)) return '';
    let t = `${v} / ${q.max}`;
    if (q.labels) t += `（${q.labels[v - q.min]}）`;
    else if (v === q.max && q.maxLabel) t += `（${q.maxLabel}）`;
    else if (v === q.min && q.minLabel) t += `（${q.minLabel}）`;
    return t;
  },
  clean: (_q, a) => a.value ?? '',
  fits: (q, value) => isInteger(value) && value >= q.min && value <= q.max,
  extras: () => NO_EXTRAS,
  markdown(q, e) {
    if (e.status !== 'answered' && e.status !== 'partial') return null;
    const parts: string[] = [];
    for (let n = q.min; n <= q.max; n++) parts.push(n === e.value ? `**【${n}】**` : String(n));
    const lines = [parts.join(' ・ ')];
    const ends: string[] = [];
    if (q.labels) ends.push(`${q.min} = ${q.labels[0]}`, `${q.max} = ${q.labels[q.labels.length - 1]}`);
    else {
      if (q.minLabel) ends.push(`${q.min} = ${q.minLabel}`);
      if (q.maxLabel) ends.push(`${q.max} = ${q.maxLabel}`);
    }
    if (ends.length) lines.push(`（${ends.join('、')}）`);
    return lines;
  },
  view(q, e) {
    const v = e.value;
    if (!hasValue(e) || !isInteger(v) || v < q.min || v > q.max) return null;
    const minLabel = q.labels ? q.labels[0] : q.minLabel;
    const maxLabel = q.labels ? q.labels[q.labels.length - 1] : q.maxLabel;
    const valueLabel = q.labels ? q.labels[v - q.min] : v === q.max ? q.maxLabel : v === q.min ? q.minLabel : undefined;
    return {
      kind: 'meter',
      min: q.min,
      max: q.max,
      value: v,
      position: (v - q.min) / (q.max - q.min),
      valueLabel,
      minLabel,
      maxLabel,
    };
  },
  seconds: (q) => 10 + readingSeconds(q),
};

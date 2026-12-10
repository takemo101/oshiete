import { labelOf, mdCell } from '../../answers/lines';
import type { Answer } from '../../answers/types';
import { asList, isFilled, isObject, isString } from '../../json';
import { IssueCollector } from '../issues';
import type { MatrixQuestion } from '../types';
import { hasValue, NO_EXTRAS, type QuestionKind } from './kind';
import { optionIds, parseOptions } from './options';
import { readingSeconds } from './timing';

/** 行ごとの答え（単一は id・複数は id の配列）。選択肢のない行は、含めない */
const cells = (v: unknown): Readonly<Record<string, unknown>> => (isObject(v) ? v : {});

/** 選択肢（列）の答えが、まだ入っていない行の数 */
const unansweredRows = (q: MatrixQuestion, a: Answer | undefined): number => {
  const v = cells(a?.value);
  const cols = optionIds(q.columns);
  return q.rows.filter((r) => {
    const x = v[r.id];
    const list = asList(x);
    const ok = q.multiple ? list?.some((y) => isString(y) && cols.has(y)) === true : isString(x) && cols.has(x);
    return !ok;
  }).length;
};

export const matrixKind: QuestionKind<MatrixQuestion> = {
  answerable: true,
  recommendable: false,
  commentByDefault: true,

  parse(raw, common, at, warnings) {
    const e = new IssueCollector(warnings);
    const rows = parseOptions(raw.rows, at, 'rows', [1, 20], e);
    const columns = parseOptions(raw.columns, at, 'columns', [2, 10], e);
    return e.finish<MatrixQuestion>(() => ({
      ...common,
      type: 'matrix',
      rows,
      columns,
      multiple: raw.multiple === true,
    }));
  },

  stateOf(q, a) {
    if (!isObject(a?.value)) return 'empty';
    const v = a.value;
    if (!q.rows.some((r) => isFilled(v[r.id]))) return 'empty';
    return unansweredRows(q, a) === 0 ? 'complete' : 'partial';
  },
  reasonOf: (q, a) => `あと ${unansweredRows(q, a)} 行、答えてください`,
  textOf(q, a) {
    const v = cells(a?.value);
    const lines: string[] = [];
    for (const r of q.rows) {
      const x = v[r.id];
      if (!isFilled(x)) continue;
      const list = asList(x);
      lines.push(
        `${r.label}：${list ? list.map((y) => labelOf(q.columns, String(y))).join('、') : labelOf(q.columns, String(x))}`,
      );
    }
    return lines.join('\n');
  },
  clean(q, a) {
    const v = cells(a.value);
    const out: Record<string, string | number | readonly string[]> = {};
    for (const r of q.rows) {
      const x = v[r.id];
      if (!isFilled(x)) continue;
      const list = asList(x);
      if (list) out[r.id] = list.map(String);
      else if (isString(x) || typeof x === 'number') out[r.id] = x;
    }
    return out;
  },
  fits: (_q, value) => isObject(value),
  extras: () => NO_EXTRAS,
  markdown(q, e) {
    if (e.status !== 'answered' && e.status !== 'partial') return null;
    const v = cells(e.value);
    const lines = [
      `| | ${q.columns.map((c) => mdCell(c.label)).join(' | ')} |`,
      `|---|${q.columns.map(() => ':-:').join('|')}|`,
    ];
    for (const r of q.rows) {
      const x = v[r.id];
      const set = new Set<unknown>(Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
      lines.push(`| ${mdCell(r.label)} | ${q.columns.map((c) => (set.has(c.id) ? '**●**' : '')).join(' | ')} |`);
    }
    return lines;
  },
  view(q, e) {
    if (!hasValue(e) || !isObject(e.value)) return null;
    const v = cells(e.value);
    const rows = q.rows.map((r) => {
      const x = v[r.id];
      const picked = isFilled(x) ? (asList(x) ?? [x]).map((y) => String(y)) : [];
      return {
        label: r.label,
        cells: picked.filter((id) => q.columns.some((c) => c.id === id)).map((id) => labelOf(q.columns, id)),
      };
    });
    if (rows.every((r) => r.cells.length === 0)) return null;
    return { kind: 'table', columns: q.columns.map((c) => c.label), rows, multiple: q.multiple };
  },
  seconds: (q) => 15 * q.rows.length + readingSeconds(q),
};

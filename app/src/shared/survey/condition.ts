// 回答の条件（showIf）：定義の検査と、評価。
import type { Answer, AnswerSheet } from '../answers/types';
import type { OptionId, QuestionId } from '../ids';
import { parseOptionId, parseQuestionId } from '../ids';
import { asList, isFilled, isObject, isString, type JsonObject } from '../json';
import { assertNever } from '../result';
import type { IssueCollector } from './issues';
import type { Condition, ConditionValue, Survey } from './types';

/** 条件の検査に必要な、定義の中の位置 */
export interface ConditionScope {
  /** 定義にある、すべての質問 id */
  readonly all: ReadonlySet<string>;
  /** この条件より前にある質問 id（前の質問だけが、条件に使える） */
  readonly before: ReadonlySet<string>;
  /** 条件を持つ質問自身（節の条件は null） */
  readonly self: string | null;
}

const OPERATORS = ['is', 'isNot', 'in', 'includes', 'gt', 'gte', 'lt', 'lte', 'answered'] as const;
type Operator = (typeof OPERATORS)[number];

const isConditionValue = (v: unknown): v is ConditionValue =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/** 条件の検査。問題があれば、`e` に集めて undefined */
export function parseCondition(
  raw: unknown,
  at: string,
  scope: ConditionScope,
  e: IssueCollector,
): Condition | undefined {
  const list = asList(raw);
  if (list) return parseConditions(list, at, scope, e);
  if (!isObject(raw)) {
    e.error(at, '条件はオブジェクトです');
    return undefined;
  }
  if (raw.all || raw.any) {
    const key = raw.all ? 'all' : 'any';
    const inner = asList(raw[key]);
    if (!inner) {
      e.error(`${at}.${key}`, '配列が必要です');
      return undefined;
    }
    const parsed = parseConditions(inner, `${at}.${key}`, scope, e);
    if (!parsed) return undefined;
    return key === 'all' ? { all: parsed } : { any: parsed };
  }
  if (raw.not) {
    const inner = parseCondition(raw.not, `${at}.not`, scope, e);
    return inner ? { not: inner } : undefined;
  }
  return parseReference(raw, at, scope, e);
}

function parseConditions(
  list: readonly unknown[],
  at: string,
  scope: ConditionScope,
  e: IssueCollector,
): readonly Condition[] | undefined {
  // すべての要素を検査して（問題を、全部集めて）から、1 つでも失敗なら、失敗にする
  const parsed = list.map((x, i) => parseCondition(x, `${at}[${i}]`, scope, e));
  return parsed.every((c): c is Condition => c !== undefined) ? parsed : undefined;
}

function parseReference(raw: JsonObject, at: string, scope: ConditionScope, e: IssueCollector): Condition | undefined {
  if (!isString(raw.q)) {
    e.error(at, 'q（参照する質問の id）が必要です');
    return undefined;
  }
  if (raw.q === scope.self) {
    e.error(at, '自分自身は参照できません');
    return undefined;
  }
  if (!scope.all.has(raw.q)) {
    e.error(at, `質問 "${raw.q}" がありません`);
    return undefined;
  }
  if (!scope.before.has(raw.q)) {
    e.warn(at, `"${raw.q}" は、この質問より後ろにあります（前の質問だけが、条件に使えます）`);
  }
  const q = parseQuestionId(raw.q);
  if (!q.ok) {
    e.error(`${at}.q`, q.errors.join(''));
    return undefined;
  }
  const row = parseRow(raw.row, at, e);
  const ops = OPERATORS.filter((o) => o in raw);
  const op = ops[0];
  if (ops.length !== 1 || op === undefined) {
    e.error(at, `演算子は、${OPERATORS.join(' / ')} のうち、ちょうど 1 つ`);
    return undefined;
  }
  if (row === null) return undefined;
  return parseOperation(op, raw[op], q.value, row, at, e);
}

/** `row`：無ければ undefined。使えない id なら null（エラーにする） */
function parseRow(raw: unknown, at: string, e: IssueCollector): OptionId | undefined | null {
  if (raw === undefined || raw === null) return undefined;
  const row = parseOptionId(raw);
  if (row.ok) return row.value;
  e.error(`${at}.row`, row.errors.join(''));
  return null;
}

function parseOperation(
  op: Operator,
  value: unknown,
  q: QuestionId,
  row: OptionId | undefined,
  at: string,
  e: IssueCollector,
): Condition | undefined {
  const ref = { q, row };
  switch (op) {
    case 'is':
    case 'isNot':
      if (isConditionValue(value)) return op === 'is' ? { ...ref, is: value } : { ...ref, isNot: value };
      e.error(`${at}.${op}`, '文字列・数値・真偽値が必要です');
      return undefined;
    case 'in': {
      const items = asList(value);
      if (!items) {
        e.error(`${at}.in`, '配列が必要です');
        return undefined;
      }
      const values = items.filter((x): x is string | number => typeof x === 'string' || typeof x === 'number');
      if (values.length !== items.length) {
        e.error(`${at}.in`, '文字列か数値の配列が必要です');
        return undefined;
      }
      return { ...ref, in: values };
    }
    case 'includes':
      if (isString(value)) return { ...ref, includes: value };
      e.error(`${at}.includes`, '文字列が必要です');
      return undefined;
    case 'gt':
      return numeric(value, op, at, e, (n) => ({ ...ref, gt: n }));
    case 'gte':
      return numeric(value, op, at, e, (n) => ({ ...ref, gte: n }));
    case 'lt':
      return numeric(value, op, at, e, (n) => ({ ...ref, lt: n }));
    case 'lte':
      return numeric(value, op, at, e, (n) => ({ ...ref, lte: n }));
    case 'answered':
      if (typeof value === 'boolean') return { ...ref, answered: value };
      e.error(`${at}.answered`, 'true か false が必要です');
      return undefined;
    default:
      return assertNever(op);
  }
}

function numeric(
  value: unknown,
  op: Operator,
  at: string,
  e: IssueCollector,
  build: (n: number) => Condition,
): Condition | undefined {
  if (typeof value === 'number') return build(value);
  e.error(`${at}.${op}`, '数値が必要です');
  return undefined;
}

/* ---------- 評価 ---------- */

const isConditionList = (c: Condition): c is readonly Condition[] => Array.isArray(c);

type EffectiveAnswers = Readonly<Record<string, Answer | undefined>>;

/** 条件を満たすか。条件が無ければ満たす */
export function evalCondition(c: Condition | undefined, answers: EffectiveAnswers): boolean {
  if (!c) return true;
  if (isConditionList(c)) return c.every((x) => evalCondition(x, answers));
  if ('all' in c) return c.all.every((x) => evalCondition(x, answers));
  if ('any' in c) return c.any.some((x) => evalCondition(x, answers));
  if ('not' in c) return !evalCondition(c.not, answers);

  const a = answers[c.q];
  let v: unknown = a && !a.pass ? a.value : undefined;
  if (c.row !== undefined) v = isObject(v) ? v[c.row] : undefined;
  const arr = asList(v);

  if ('answered' in c) return isFilled(v) === c.answered;
  if ('is' in c) return arr ? arr.includes(c.is) : v === c.is;
  if ('isNot' in c) return arr ? !arr.includes(c.isNot) : v !== c.isNot;
  if ('in' in c) {
    const wanted: readonly unknown[] = c.in;
    return arr ? arr.some((x) => wanted.includes(x)) : wanted.includes(v);
  }
  if ('includes' in c) return arr ? arr.includes(c.includes) : typeof v === 'string' && v.includes(c.includes);
  const n = typeof v === 'number' ? v : null;
  if (n === null) return false;
  if ('gt' in c) return n > c.gt;
  if ('gte' in c) return n >= c.gte;
  if ('lt' in c) return n < c.lt;
  return n <= c.lte;
}

/** 条件が参照する質問の id（重複なし。出てくる順） */
export function conditionRefs(c: Condition | undefined): readonly QuestionId[] {
  const refs = new Set<QuestionId>();
  const visit = (x: Condition): void => {
    if (isConditionList(x)) x.forEach(visit);
    else if ('all' in x) x.all.forEach(visit);
    else if ('any' in x) x.any.forEach(visit);
    else if ('not' in x) visit(x.not);
    else refs.add(x.q);
  };
  if (c) visit(c);
  return [...refs];
}

/**
 * 質問 id → 表示するか。隠れた質問の回答は、後の質問の条件に効かない。
 */
export function computeVisible(s: Survey, sheet: AnswerSheet): Readonly<Record<string, boolean>> {
  const effective: Record<string, Answer> = {};
  const visible: Record<string, boolean> = {};
  for (const section of s.sections) {
    const sectionOk = evalCondition(section.showIf, effective);
    for (const q of section.questions) {
      const ok = sectionOk && evalCondition(q.showIf, effective);
      visible[q.id] = ok;
      const a = sheet.answers[q.id];
      if (ok && a) effective[q.id] = a;
    }
  }
  return visible;
}

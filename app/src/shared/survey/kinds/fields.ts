// 質問の定義の、項目 1 つぶんの検査（種類ごとのファイルが共有する。意図は「項目の型の検査」だけ）。
import { isInteger, isString, type JsonObject } from '../../json';
import type { IssueCollector } from '../issues';

/** 整数の項目。無ければ undefined。整数でなければ、エラーにして undefined */
export function integerField(raw: JsonObject, field: string, at: string, e: IssueCollector): number | undefined {
  const v = raw[field];
  if (v === undefined || v === null) return undefined;
  if (isInteger(v)) return v;
  e.error(`${at}.${field}`, '整数が必要です');
  return undefined;
}

/** 数値の項目。無ければ undefined。数値でなければ、エラーにして undefined */
export function numberField(raw: JsonObject, field: string, at: string, e: IssueCollector): number | undefined {
  const v = raw[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'number') return v;
  e.error(`${at}.${field}`, '数値が必要です');
  return undefined;
}

/** 文字列なら、その値。そうでなければ undefined（型の違いは、エラーにしない任意の文言用） */
export const stringField = (v: unknown): string | undefined => (isString(v) ? v : undefined);

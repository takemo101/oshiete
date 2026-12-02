// 選択肢（Option）の検査。single / multi / rank / matrix / allocate / compare が共有する。

import type { Answer } from '../../answers/types';
import type { OptionId } from '../../ids';
import { parseOptionId } from '../../ids';
import { asList, isObject, isString, type JsonObject } from '../../json';
import type { IssueCollector } from '../issues';
import type { Option } from '../types';

export type OptionBounds = readonly [min: number, max: number];

const strings = (v: unknown): readonly string[] | undefined => asList(v)?.filter(isString);

/**
 * 選択肢の一覧。文字列は `{ label }` として扱い、id が無ければ `o1`・`o2`… を振る。
 * `extra` は、種類に固有の項目（compare の preview）を検査して返す（id が使えない選択肢でも、呼ぶ）。
 */
export function parseOptions(
  list: unknown,
  at: string,
  field: string,
  bounds: OptionBounds,
  e: IssueCollector,
  extra: (raw: JsonObject, at: string) => Partial<Option> = () => ({}),
): Option[] {
  const out: Option[] = [];
  const items = asList(list);
  if (!items) {
    e.error(`${at}.${field}`, '配列が必要です');
    return out;
  }
  if (items.length < bounds[0] || items.length > bounds[1]) {
    e.error(`${at}.${field}`, `${bounds[0]}〜${bounds[1]} 個にしてください（いま ${items.length} 個）`);
  }
  const seen = new Set<string>();
  items.forEach((item, i) => {
    const p = `${at}.${field}[${i}]`;
    const o: unknown = isString(item) ? { label: item } : item;
    if (!isObject(o) || !isString(o.label) || !o.label.trim()) {
      e.error(p, 'label（表示する文字）が必要です');
      return;
    }
    const extras = extra(o, p);
    const rawId = o.id === undefined || o.id === null ? `o${i + 1}` : String(o.id);
    const id = parseOptionId(rawId);
    if (!id.ok) {
      e.error(`${p}.id`, `"${rawId}" は使えません（英数字・_ - . で 40 字以内）`);
      return;
    }
    if (seen.has(rawId)) {
      e.error(`${p}.id`, `"${rawId}" が重複しています`);
      return;
    }
    seen.add(rawId);
    const option: Option = {
      id: id.value,
      label: o.label,
      description: isString(o.description) ? o.description : undefined,
      image: isString(o.image) ? o.image : undefined,
      other: o.other === true ? true : undefined,
      exclusive: o.exclusive === true ? true : undefined,
      pros: strings(o.pros),
      cons: strings(o.cons),
      aside: isString(o.aside) ? o.aside : undefined,
      ...extras,
    };
    out.push(option);
  });
  return out;
}

export interface Recommendation {
  readonly recommended?: readonly OptionId[];
  readonly why?: string;
  readonly reversible?: boolean;
}

/** `recommended`（id か id の配列）・`why`・`reversible`。`recommended` は、選択肢にある id だけ */
export function parseRecommendation(
  raw: JsonObject,
  options: readonly Option[],
  at: string,
  e: IssueCollector,
): Recommendation {
  const why = isString(raw.why) ? raw.why : undefined;
  const reversible = typeof raw.reversible === 'boolean' ? raw.reversible : undefined;
  if (raw.recommended === undefined || raw.recommended === null) return { why, reversible };
  const wanted: readonly unknown[] = asList(raw.recommended) ?? [raw.recommended];
  const recommended: OptionId[] = [];
  for (const r of wanted) {
    const found = options.find((o) => o.id === r);
    if (found) recommended.push(found.id);
    else e.error(`${at}.recommended`, `"${String(r)}" は選択肢にありません`);
  }
  return { recommended, why, reversible };
}

export const optionIds = (options: readonly Option[]): ReadonlySet<string> => new Set<string>(options.map((o) => o.id));

/** 「その他」の自由記述（前後の空白を除く。なければ空） */
export const otherText = (a: Answer | undefined): string => (isString(a?.other) ? a.other.trim() : '');

/** `allowOther: true` なら、選択肢の末尾に、自由記述の入力欄が出る「その他」（id `other`）を足す（single・multi） */
export function parseAllowOther(raw: JsonObject, options: Option[], at: string, e: IssueCollector): void {
  if (raw.allowOther !== true) return;
  const id = parseOptionId('other');
  if (options.some((o) => o.id === 'other')) {
    e.error(`${at}.options`, 'allowOther を使うときは、id "other" の選択肢を作らないでください');
  } else if (id.ok) {
    options.push({
      id: id.value,
      label: isString(raw.otherLabel) && raw.otherLabel ? raw.otherLabel : 'その他',
      other: true,
    });
  }
}

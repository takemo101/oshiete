// 応答を parse する小さな部品（全ドメインが共有する）。形が違うときは `undefined`（呼び出し側が「応答の形が違う」と出す）。`as` は使わない。

export const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const asString = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
export const asCount = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;
export const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find((x) => x === v);

/** 無い・null は `null`、数値は数値、それ以外（形が違う）は `undefined` */
export const optionalNumber = (v: unknown): number | null | undefined =>
  v === undefined || v === null ? null : typeof v === 'number' && Number.isFinite(v) ? v : undefined;
/** 無いときは `undefined`、文字列はそれ。形が違うときは、`null`（呼び出し側で失敗にする） */
export const optionalString = (v: unknown): string | undefined | null =>
  v === undefined ? undefined : typeof v === 'string' ? v : null;

export function parseList<T>(v: unknown, parse: (x: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: T[] = [];
  for (const item of v) {
    const parsed = parse(item);
    if (parsed === undefined) return undefined;
    out.push(parsed);
  }
  return out;
}

/** 無いときは空。あって形が違うときは `undefined` */
export const optionalList = <T>(v: unknown, parse: (x: unknown) => T | undefined): T[] | undefined =>
  v === undefined ? [] : parseList(v, parse);

/** 無い・null は `null`、文字列は文字列、それ以外（形が違う）は `undefined` */
export const nullableString = (v: unknown): string | null | undefined =>
  v === undefined || v === null ? null : typeof v === 'string' ? v : undefined;

/** 状態の変更・削除の応答（中身は使わない。`ok:true` だけ確かめる） */
export const parseAck = (v: unknown): true | undefined => (isRecord(v) && v.ok === true ? true : undefined);

// `unknown`（境界から来た JSON）を、型つきの値へ絞る小さな判定。parse 系の関数だけが使う。

export type JsonObject = Readonly<Record<string, unknown>>;

export const isObject = (v: unknown): v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isString = (v: unknown): v is string => typeof v === 'string';
export const isInteger = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
export const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 配列なら、その要素（`unknown`）。配列でなければ null */
export const asList = (v: unknown): readonly unknown[] | null => (Array.isArray(v) ? v : null);

/** 値があるか（空文字・空配列・空オブジェクト・null は「ない」） */
export function isFilled(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  if (isObject(v)) return Object.keys(v).length > 0;
  return true;
}

/** `allowed` のどれかと等しければ、その値。そうでなければ undefined（`as` なしで、リテラル型へ絞る） */
export function pick<T extends string | number>(v: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((a) => a === v);
}

// 招待者の名前（1 行に 1 人で貼った文）の、その場の検査：名前の共通の制約（parts/name-rule.ts）に、貼った中の重複・招待済み・人数の上限を足す。
// 先に見せるだけ（最後の判断は、サーバー）。
import { nameProblem } from './name-rule';

/** 1 回に追加できる人数・1 アンケートの招待者の上限 */
export const MAX_PER_ADD = 200;
export const MAX_PER_SURVEY = 1000;

export interface NameCheck {
  /** 追加する名前（空行を除き、前後の空白を除いたもの） */
  readonly names: readonly string[];
  /** 貼った文の中で、重なっている名前 */
  readonly repeated: readonly string[];
  /** すでに招待済みの名前 */
  readonly existing: readonly string[];
  /** 使えない名前 */
  readonly invalid: readonly string[];
  /** 人数の上限を超えるとき、その説明 */
  readonly limit: string | undefined;
  /** そのまま送れる */
  readonly ok: boolean;
}

export function checkNames(text: string, existingNames: readonly string[]): NameCheck {
  const names = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  const taken = new Set(existingNames);
  const existing = [...seen].filter((name) => taken.has(name));
  const invalid = [...seen].filter((name) => nameProblem(name) !== undefined);
  const limit =
    names.length > MAX_PER_ADD
      ? `1 回に追加できるのは、${MAX_PER_ADD} 人までです（いま ${names.length} 人）`
      : existingNames.length + seen.size > MAX_PER_SURVEY
        ? `1 つのアンケートの招待は、${MAX_PER_SURVEY} 人までです`
        : undefined;
  const ok =
    names.length > 0 && repeated.size === 0 && existing.length === 0 && invalid.length === 0 && limit === undefined;
  return { names, repeated: [...repeated], existing, invalid, limit, ok };
}

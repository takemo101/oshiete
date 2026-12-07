// 招待者の名前（1 行に 1 人で貼った文）の、その場の検査。サーバーの検査と同じ規則（1〜60 文字・前後の空白を除く・制御文字なし・アンケートの中で一意）を、
// 先に見せるだけ（最後の判断は、サーバー）。

export const MAX_NAME_LENGTH = 60;
/** 1 回に追加できる人数・1 アンケートの招待者の上限 */
export const MAX_PER_ADD = 200;
export const MAX_PER_SURVEY = 1000;

// biome-ignore lint/suspicious/noControlCharactersInRegex: 名前に制御文字を入れない検査（そのための正規表現）
const CONTROL = /[\u0000-\u001f\u007f]/;

/** 名前として使えるか（前後の空白は、除いたあと）。使えなければ、理由 */
export function nameProblem(name: string): string | undefined {
  if (name === '') return '名前が空です';
  if ([...name].length > MAX_NAME_LENGTH) return `${MAX_NAME_LENGTH} 文字までです`;
  if (CONTROL.test(name)) return '使えない文字（制御文字）が入っています';
  return undefined;
}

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

// 名前（招待者・API キー）の共通の制約：1〜60 文字・前後の空白を除く・制御文字なし。サーバーの検査と同じ規則を、先に見せるだけ（最後の判断は、サーバー）。

export const MAX_NAME_LENGTH = 60;
// biome-ignore lint/suspicious/noControlCharactersInRegex: 名前に制御文字を入れない検査（そのための正規表現）
const CONTROL = /[\u0000-\u001f\u007f]/;

/** 名前として使えるか（前後の空白は、除いたあと）。使えなければ、理由 */
export function nameProblem(name: string): string | undefined {
  if (name === '') return '名前が空です';
  if ([...name].length > MAX_NAME_LENGTH) return `${MAX_NAME_LENGTH} 文字までです`;
  if (CONTROL.test(name)) return '使えない文字（制御文字）が入っています';
  return undefined;
}

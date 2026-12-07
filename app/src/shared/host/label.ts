// 名前（招待者の名前・API キーの名前）：前後の空白を除いて、1〜60 文字（コードポイント）・制御文字なし。
import { fail, ok, type Result } from '../result';

export const LABEL_MAX = 60;

// 制御文字（改行・タブを含む）・行区切り・書式制御（見えない文字・向きの上書き）を、入れない
const FORBIDDEN = /[\p{Cc}\p{Zl}\p{Zp}\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u;

export function parseLabel(raw: unknown): Result<string, string> {
  if (typeof raw !== 'string') return fail('文字列にしてください');
  const name = raw.trim();
  if (name === '') return fail('空にはできません');
  if ([...name].length > LABEL_MAX) return fail(`${LABEL_MAX} 文字までです`);
  if (FORBIDDEN.test(name)) return fail('制御文字・見えない文字は使えません');
  return ok(name);
}

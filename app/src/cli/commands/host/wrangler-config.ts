// `wrangler.jsonc`（コメント・末尾のカンマを許す JSON）から、D1 の名前と id を読み、`database_id` を書き込む。
import { z } from 'zod';
import { fail, ok, type Result } from '../../../shared';

/** JSONC → JSON の文字（文字列の中は、触らない）。コメントを除き、末尾のカンマを除く */
function stripJsonc(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i] ?? '';
    const next = text[i + 1];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else {
      out += ch;
      i++;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

const WranglerSchema = z.object({
  name: z.string().min(1),
  d1_databases: z.array(z.object({ database_name: z.string().min(1), database_id: z.string().optional() })).min(1),
});

export interface WranglerInfo {
  readonly name: string;
  readonly databaseName: string;
  /** 空・未設定は、未作成 */
  readonly databaseId: string;
}

export function readWranglerConfig(text: string, file: string): Result<WranglerInfo, string> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonc(text));
  } catch (e) {
    return fail(`${file} を読めません: ${e instanceof Error ? e.message : e}`);
  }
  const parsed = WranglerSchema.safeParse(raw);
  if (!parsed.success)
    return fail(`${file} に、name と d1_databases（database_name つき）が必要です。oshiete host init で作り直せます`);
  const db = parsed.data.d1_databases[0];
  return ok({ name: parsed.data.name, databaseName: db?.database_name ?? '', databaseId: db?.database_id ?? '' });
}

const DATABASE_ID = /("database_id"\s*:\s*)"[^"]*"/;

/** `"database_id": "…"` を書き換える。なければ、失敗（書式が想定と違う） */
export function setDatabaseId(text: string, id: string): Result<string, string> {
  if (!DATABASE_ID.test(text)) return fail('wrangler.jsonc に "database_id" の行がありません。手で書き足してください');
  return ok(text.replace(DATABASE_ID, (_m, head: string) => `${head}${JSON.stringify(id)}`));
}

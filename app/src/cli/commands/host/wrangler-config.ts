// `wrangler.jsonc`（コメント・末尾のカンマを許す JSON）から、D1 の名前と id を読み、`database_id` を書き込む。
import { z } from 'zod';
import { fail, ok, type Result } from '../../../shared';

/** JSONC → JSON の文字（文字列の中は、触らない）。コメントを除き、末尾のカンマを除く */
export function stripJsonc(text: string): string {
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

const DestroySchema = z.object({
  name: z.string().min(1),
  d1_databases: z.array(z.object({ database_name: z.string().min(1) })).optional(),
});

export interface DestroyTargets {
  readonly name: string;
  readonly databaseName: string;
}

/** 消す対象：Worker の名前と、D1 の名前（`d1_databases[0].database_name`、なければ `<name>-db`）。D1 の id は、いらない */
export function readDestroyTargets(text: string, file: string): Result<DestroyTargets, string> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonc(text));
  } catch (e) {
    return fail(`${file} を読めません: ${e instanceof Error ? e.message : e}`);
  }
  const parsed = DestroySchema.safeParse(raw);
  if (!parsed.success) return fail(`${file} に、name（Worker の名前）が必要です`);
  const { name, d1_databases } = parsed.data;
  return ok({ name, databaseName: d1_databases?.[0]?.database_name ?? `${name}-db` });
}

const DATABASE_ID = /("database_id"\s*:\s*)"[^"]*"/;

/** `"database_id": "…"` を書き換える。なければ、失敗（書式が想定と違う） */
export function setDatabaseId(text: string, id: string): Result<string, string> {
  if (!DATABASE_ID.test(text)) return fail('wrangler.jsonc に "database_id" の行がありません。手で書き足してください');
  return ok(text.replace(DATABASE_ID, (_m, head: string) => `${head}${JSON.stringify(id)}`));
}

const ROOM_CLASS = 'RoomDurableObject';
const ROOM_BINDING = { name: 'ROOM', class_name: ROOM_CLASS } as const;

export interface RoomSetup {
  readonly text: string;
  /** 足したもの（なければ、空：何も変えていない） */
  readonly added: readonly string[];
  /** コメントを、失った（JSON を組み直したため） */
  readonly commentsLost: boolean;
}

export const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v)) : undefined;
const asArray = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

/** 最初の `{`（コメント・文字列の外）の次の位置 */
export function afterRootBrace(text: string): number {
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '{') return i + 1;
    if (ch === '/' && next === '/') while (i < text.length && text[i] !== '\n') i++;
    else if (ch === '/' && next === '*')
      i = text.indexOf('*/', i + 2) < 0 ? text.length : text.indexOf('*/', i + 2) + 2;
    else i++;
  }
  return -1;
}

const hasRoomBinding = (root: Record<string, unknown>): boolean =>
  asArray(asRecord(root.durable_objects)?.bindings).some((b) => asRecord(b)?.name === ROOM_BINDING.name);

const hasRoomMigration = (root: Record<string, unknown>): boolean =>
  asArray(root.migrations).some((m) =>
    [...asArray(asRecord(m)?.new_sqlite_classes), ...asArray(asRecord(m)?.new_classes)].includes(ROOM_CLASS),
  );

/**
 * 共同回答の部屋（Durable Object `ROOM`）の設定が、足りなければ足す（冪等：あれば、何も変えない）。
 * `durable_objects`・`migrations` が、どちらも無い（または、片方だけ無い）ふつうの場合は、先頭に書き足す（コメント・利用者の項目は、そのまま）。
 * 利用者が、すでに自分の `durable_objects`・`migrations` を持っているときは、JSON を組み直して足す（コメントは、消える）。
 */
export function ensureRoomSetup(text: string, file: string): Result<RoomSetup, string> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonc(text));
  } catch (e) {
    return fail(`${file} を読めません: ${e instanceof Error ? e.message : e}`);
  }
  const root = asRecord(raw);
  if (!root) return fail(`${file} が、オブジェクトではありません`);
  const needBinding = !hasRoomBinding(root);
  const needMigration = !hasRoomMigration(root);
  if (!needBinding && !needMigration) return ok({ text, added: [], commentsLost: false });

  const added = [
    ...(needBinding ? ['durable_objects.bindings（ROOM）'] : []),
    ...(needMigration ? ['migrations（RoomDurableObject）'] : []),
  ];
  const tag = asArray(root.migrations).some((m) => asRecord(m)?.tag === 'v1') ? `room-${added.length}` : 'v1';
  const migration = { tag, new_sqlite_classes: [ROOM_CLASS] };
  const simple =
    (!needBinding || root.durable_objects === undefined) && (!needMigration || root.migrations === undefined);
  const head = afterRootBrace(text);
  if (simple && head >= 0) {
    const block = (key: string, value: unknown): string =>
      `  ${JSON.stringify(key)}: ${JSON.stringify(value, null, 2).replaceAll('\n', '\n  ')},`;
    const lines = [
      ...(needBinding ? [block('durable_objects', { bindings: [ROOM_BINDING] })] : []),
      ...(needMigration ? [block('migrations', [migration])] : []),
    ];
    return ok({ text: `${text.slice(0, head)}\n${lines.join('\n')}${text.slice(head)}`, added, commentsLost: false });
  }
  const durable = asRecord(root.durable_objects) ?? {};
  const next = {
    ...root,
    ...(needBinding ? { durable_objects: { ...durable, bindings: [...asArray(durable.bindings), ROOM_BINDING] } } : {}),
    ...(needMigration ? { migrations: [...asArray(root.migrations), migration] } : {}),
  };
  return ok({
    text: `${JSON.stringify(next, null, 2)}\n`,
    added,
    commentsLost: text.includes('//') || text.includes('/*'),
  });
}

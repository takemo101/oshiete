// 部屋の保存（Durable Object の `ctx.storage`。SQLite バックエンド）。キー：`meta`（rev・時刻・提出・貢献者）・`a:<qid>`（質問ごとの回答）。
// 変わった質問だけを書く。読むときは、境界として parse する（壊れていたら、保存先の破損：止める）。

import {
  type Held,
  invariant,
  type PersistedRoom,
  type RoomMeta,
  type RoomPatch,
  type RoomPersistence,
} from '../shared';
import { asList, isObject } from '../shared/json';
import { decodeEntry, readInt, readText, readTextOrNull } from './room-wire';

/** `ctx.storage` のうち、使う部分 */
export interface DurableStorageLike {
  get(key: string): Promise<unknown>;
  list(options: { prefix: string }): Promise<Map<string, unknown>>;
  put(entries: Record<string, unknown>): Promise<void>;
  deleteAll(): Promise<void>;
}

const ANSWER_PREFIX = 'a:';

function metaOf(raw: unknown): RoomMeta {
  invariant(isObject(raw), '保存された部屋（meta）が読めません');
  const contributors = asList(raw.contributors);
  invariant(contributors !== null, '保存された部屋（contributors）が読めません');
  return {
    rev: readInt(raw.rev, 'meta.rev'),
    startedAt: readText(raw.startedAt, 'meta.startedAt'),
    updatedAt: readText(raw.updatedAt, 'meta.updatedAt'),
    submittedAt: readTextOrNull(raw.submittedAt, 'meta.submittedAt'),
    submittedBy: readTextOrNull(raw.submittedBy, 'meta.submittedBy'),
    contributors: contributors.map((c) => {
      invariant(isObject(c), '保存された部屋（contributor）が読めません');
      return { name: readText(c.name, 'contributor.name'), at: readText(c.at, 'contributor.at') };
    }),
  };
}

function heldOf(raw: unknown): Held {
  invariant(isObject(raw), '保存された回答が読めません');
  return {
    entry: raw.entry === null ? null : decodeEntry(raw.entry),
    by: readText(raw.by, 'by'),
    byPid: readText(raw.byPid, 'byPid'),
    at: readText(raw.at, 'at'),
    rev: readInt(raw.rev, 'rev'),
  };
}

/** 1 つの Durable Object が、1 つのアンケートの部屋を持つ（`idFromName(surveyId)`）。`id` は、その名前（キーには使わない） */
export class StoragePersistence implements RoomPersistence {
  constructor(private readonly storage: DurableStorageLike) {}

  async load(): Promise<PersistedRoom | undefined> {
    const meta = await this.storage.get('meta');
    if (meta === undefined) return undefined;
    const answers: Record<string, Held> = {};
    for (const [key, value] of await this.storage.list({ prefix: ANSWER_PREFIX })) {
      answers[key.slice(ANSWER_PREFIX.length)] = heldOf(value);
    }
    return { meta: metaOf(meta), answers };
  }

  async save(_id: unknown, patch: RoomPatch): Promise<void> {
    const entries: Record<string, unknown> = { meta: patch.meta };
    for (const [qid, held] of Object.entries(patch.answers)) entries[`${ANSWER_PREFIX}${qid}`] = held;
    await this.storage.put(entries);
  }

  async erase(): Promise<void> {
    await this.storage.deleteAll();
  }
}

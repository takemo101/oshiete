// D1 の代わりの node:sqlite（schema.sql を流した本物の SQL）。D1 のアダプタ・Durable Object のテストが使う。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { D1Like } from '../../src/host/d1-repository';

/** node:sqlite（Node 22.13 以上）の DB を、D1 の形にして返す関数。ないときは undefined */
export async function sqliteD1Factory(): Promise<(() => D1Like) | undefined> {
  let sqlite: typeof import('node:sqlite');
  try {
    sqlite = await import('node:sqlite');
  } catch {
    // 古い Node には、node:sqlite がない。D1 の契約テストは、飛ばす
    return undefined;
  }
  const schema = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/host/schema.sql'),
    'utf8',
  );
  return () => {
    const db = new sqlite.DatabaseSync(':memory:');
    db.exec(schema);
    db.exec(schema); // deploy のたびに流す：2 回目も通る
    const statement = (sql: string, values: readonly unknown[] = []) => ({
      bind: (...v: readonly unknown[]) => statement(sql, v),
      first: async () => db.prepare(sql).get(...(values as never[])) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...(values as never[])) }),
      run: async () => db.prepare(sql).run(...(values as never[])),
    });
    return {
      prepare: (sql) => statement(sql),
      batch: async (list) => {
        db.exec('BEGIN');
        try {
          for (const s of list) await s.run();
          db.exec('COMMIT');
        } catch (fault) {
          db.exec('ROLLBACK');
          throw fault;
        }
      },
    };
  };
}

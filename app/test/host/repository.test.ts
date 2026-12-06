// `HostRepository` の契約：メモリ・ファイル（`host dev`）・D1（node:sqlite で、schema.sql を流した本物の SQL）に、同じものを流す。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { D1HostRepository, type D1Like } from '../../src/host/d1-repository';
import { FileHostRepository } from '../../src/server/host-file-repository';
import {
  asSurveyHash,
  emptySheet,
  type HostRepository,
  InMemoryHostRepository,
  parsePid,
  parseSurveyId,
  type StoredResponse,
  type StoredSurvey,
  withAnswer,
} from '../../src/shared';
import { qid } from '../shared/builders';
import { rmTmp, tmpDir } from '../support/tmp';

const must = <T>(r: { ok: true; value: T } | { ok: false; errors: readonly unknown[] }): T => {
  if (!r.ok) throw new Error('parse に失敗');
  return r.value;
};
const sid = (s: string) => must(parseSurveyId(s));
const pid = (c: string) => must(parsePid(c.repeat(32)));

const survey = (id: string, extra: Partial<StoredSurvey> = {}): StoredSurvey => ({
  id: sid(id),
  title: `題 ${id}`,
  share: 'distribute',
  definition: { id, title: `題 ${id}`, 日本語: ['a', { b: 1 }] },
  hash: asSurveyHash('h'.repeat(14)),
  status: 'open',
  closeMessage: '',
  deadline: null,
  passwordHash: 'pbkdf2$100000$aa$bb',
  passwordVersion: 1,
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
  ...extra,
});

const response = (id: string, p: string, extra: Partial<StoredResponse> = {}): StoredResponse => ({
  surveyId: sid(id),
  pid: pid(p),
  sheet: {
    ...withAnswer({ ...emptySheet(), startedAt: '2026-12-06T00:00:01.000Z' }, qid('q1'), {
      value: ['x', 'y'],
      comment: '補足',
      pins: [],
    }),
    updatedAt: '2026-12-06T00:00:02.000Z',
  },
  startedAt: '2026-12-06T00:00:01.000Z',
  updatedAt: '2026-12-06T00:00:02.000Z',
  submittedAt: null,
  ...extra,
});

interface Harness {
  readonly repo: HostRepository;
  cleanup(): void;
}

/** node:sqlite（Node 22.13 以上）の DB を、D1 の形にして返す関数。ないときは undefined */
async function sqliteD1Factory(): Promise<(() => D1Like) | undefined> {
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

const newD1 = await sqliteD1Factory();
const cases: [string, () => Harness][] = [
  ['メモリ', () => ({ repo: new InMemoryHostRepository(), cleanup: () => undefined })],
  [
    'ファイル',
    () => {
      const dir = tmpDir('oshiete-host-repo-');
      return { repo: new FileHostRepository(dir), cleanup: () => rmTmp(dir) };
    },
  ],
];
if (newD1) cases.push(['D1（node:sqlite）', () => ({ repo: new D1HostRepository(newD1()), cleanup: () => undefined })]);

describe.each(cases)('HostRepository の契約：%s', (_name, make) => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const c of cleanups.splice(0)) c();
  });
  const open = async (): Promise<HostRepository> => {
    const h = make();
    cleanups.push(h.cleanup);
    return h.repo;
  };

  it('アンケートを、そのまま保存して読める（定義は JSON のまま・日本語・入れ子）。上書きできる', async () => {
    const repo = await open();
    expect(await repo.getSurvey(sid('a'))).toBeUndefined();
    await repo.putSurvey(survey('a'));
    expect(await repo.getSurvey(sid('a'))).toEqual(survey('a'));
    await repo.putSurvey(
      survey('a', {
        status: 'hidden',
        closeMessage: '終了',
        deadline: '2027-01-01T00:00:00.000Z',
        passwordHash: null,
        passwordVersion: 4,
      }),
    );
    expect(await repo.getSurvey(sid('a'))).toMatchObject({
      status: 'hidden',
      closeMessage: '終了',
      deadline: '2027-01-01T00:00:00.000Z',
      passwordHash: null,
      passwordVersion: 4,
    });
  });

  it('一覧は、新しい順（同時刻は id 順）', async () => {
    const repo = await open();
    await repo.putSurvey(survey('b', { createdAt: '2026-12-06T00:00:00.000Z' }));
    await repo.putSurvey(survey('a', { createdAt: '2026-12-06T00:00:00.000Z' }));
    await repo.putSurvey(survey('c', { createdAt: '2026-12-07T00:00:00.000Z' }));
    expect((await repo.listSurveys()).map((s) => s.id)).toEqual(['c', 'a', 'b']);
  });

  it('回答：保存・読み出し・人数。回答は、アンケートごと', async () => {
    const repo = await open();
    await repo.putSurvey(survey('a'));
    await repo.putSurvey(survey('b'));
    await repo.putResponse(response('a', '1'));
    await repo.putResponse(response('a', '2', { submittedAt: '2026-12-06T01:00:00.000Z' }));
    await repo.putResponse(response('b', '3'));
    expect(await repo.getResponse(sid('a'), pid('1'))).toEqual(response('a', '1'));
    expect(await repo.getResponse(sid('a'), pid('3'))).toBeUndefined();
    expect((await repo.listResponses(sid('a'))).map((r) => r.pid)).toEqual([pid('1'), pid('2')]);
    expect(await repo.countResponses(sid('a'))).toEqual({ total: 2, submitted: 1, partial: 1 });
    expect(await repo.countResponses(sid('zzz'))).toEqual({ total: 0, submitted: 0, partial: 0 });
  });

  it('途中保存が、提出済みの印と、始めた時刻を消さない（同時に来た提出を取り消さない）', async () => {
    const repo = await open();
    await repo.putSurvey(survey('a'));
    await repo.putResponse(response('a', '1', { submittedAt: '2026-12-06T01:00:00.000Z' }));
    await repo.putResponse(
      response('a', '1', { startedAt: '2026-12-06T09:00:00.000Z', updatedAt: '2026-12-06T09:00:00.000Z' }),
    );
    const got = await repo.getResponse(sid('a'), pid('1'));
    expect(got).toMatchObject({
      submittedAt: '2026-12-06T01:00:00.000Z',
      startedAt: '2026-12-06T00:00:01.000Z',
      updatedAt: '2026-12-06T09:00:00.000Z',
    });
  });

  it('回答の削除は 1 件だけ。アンケートの削除は、回答も消す', async () => {
    const repo = await open();
    await repo.putSurvey(survey('a'));
    await repo.putSurvey(survey('b'));
    await repo.putResponse(response('a', '1'));
    await repo.putResponse(response('a', '2'));
    await repo.putResponse(response('b', '3'));
    await repo.deleteResponse(sid('a'), pid('1'));
    expect((await repo.listResponses(sid('a'))).map((r) => r.pid)).toEqual([pid('2')]);
    await repo.deleteSurvey(sid('a'));
    expect(await repo.getSurvey(sid('a'))).toBeUndefined();
    expect(await repo.listResponses(sid('a'))).toEqual([]);
    expect(await repo.listResponses(sid('b'))).toHaveLength(1);
  });

  it('総当たりの記録：窓の中だけを数える。キーごと', async () => {
    const repo = await open();
    await repo.attempts.record('k', 1000);
    await repo.attempts.record('k', 2000);
    await repo.attempts.record('other', 2000);
    expect(await repo.attempts.count('k', 0)).toBe(2);
    expect(await repo.attempts.count('k', 1000)).toBe(1);
    expect(await repo.attempts.count('k', 2000)).toBe(0);
    expect(await repo.attempts.count('none', 0)).toBe(0);
  });
});

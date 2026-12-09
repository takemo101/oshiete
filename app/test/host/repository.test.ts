// `HostRepository` の契約：メモリ・ファイル（`host dev`）・D1（node:sqlite で、schema.sql を流した本物の SQL）に、同じものを流す。
import { afterEach, describe, expect, it } from 'vitest';
import { D1HostRepository } from '../../src/host/d1-repository';
import { FileHostRepository } from '../../src/server/host-file-repository';
import {
  asSurveyHash,
  emptySheet,
  type HostRepository,
  InMemoryHostRepository,
  parseApiKeyId,
  parseInviteId,
  parsePid,
  parseStoredPid,
  parseSurveyId,
  pidOfInvite,
  ridOf,
  type StoredApiKey,
  type StoredInvite,
  type StoredResponse,
  type StoredSurvey,
  withAnswer,
} from '../../src/shared';
import { qid } from '../shared/builders';
import { sqliteD1Factory } from '../support/sqlite-d1';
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
  access: 'password',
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

const iid = (c: string) => must(parseInviteId(`inv_${c.repeat(32)}`));
const invite = (id: string, c: string, name: string, extra: Partial<StoredInvite> = {}): StoredInvite => ({
  id: iid(c),
  surveyId: sid(id),
  name,
  tokenHash: c.repeat(64),
  tokenVersion: 1,
  createdAt: '2026-12-06T00:00:00.000Z',
  expiresAt: null,
  firstOpenedAt: null,
  lastOpenedAt: null,
  openCount: 0,
  revokedAt: null,
  ...extra,
});

const apiKey = (c: string, extra: Partial<StoredApiKey> = {}): StoredApiKey => ({
  id: must(parseApiKeyId(`key_${c.repeat(32)}`)),
  name: `キー ${c}`,
  keyHash: c.repeat(64),
  prefix: `osk_${c.repeat(6)}`,
  scope: 'full',
  createdAt: '2026-12-06T00:00:00.000Z',
  expiresAt: null,
  lastUsedAt: null,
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

  it('取り込んだ回答（pid＝imp_＋32 桁）を、保存して読める・一覧・印・削除', async () => {
    const repo = await open();
    await repo.putSurvey(survey('a'));
    const imp = must(parseStoredPid(`imp_${'a'.repeat(32)}`));
    await repo.putResponse({ ...response('a', '1'), pid: imp, submittedAt: '2026-12-06T05:00:00.000Z' });
    expect((await repo.getResponse(sid('a'), imp))?.pid).toBe(imp);
    expect((await repo.listResponseMarks(sid('a'))).map((m) => m.pid)).toEqual([imp]);
    expect(ridOf(imp)).toBe(imp);
    await repo.deleteResponse(sid('a'), imp);
    expect(await repo.listResponses(sid('a'))).toEqual([]);
  });

  it('まとめて書く（putResponses）：putResponse と同じ規則（始めた時刻・提出の印を残す）。空でもよい', async () => {
    const repo = await open();
    await repo.putSurvey(survey('a'));
    await repo.putResponses([]);
    await repo.putResponse(response('a', '1', { submittedAt: '2026-12-06T01:00:00.000Z' }));
    await repo.putResponses([
      response('a', '1', { startedAt: '2026-12-06T09:00:00.000Z' }),
      response('a', '2'),
      response('a', '3', { submittedAt: '2026-12-06T02:00:00.000Z' }),
    ]);
    expect(await repo.countResponses(sid('a'))).toEqual({ total: 3, submitted: 2, partial: 1 });
    expect(await repo.getResponse(sid('a'), pid('1'))).toMatchObject({
      startedAt: '2026-12-06T00:00:01.000Z',
      submittedAt: '2026-12-06T01:00:00.000Z',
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

  describe('招待者（access: invite）', () => {
    it('入り方（survey_access）を、保存して読める。password に戻すと、行が消える。一覧にも出る', async () => {
      const repo = await open();
      await repo.putSurvey(survey('a', { access: 'invite' }));
      await repo.putSurvey(survey('b'));
      expect((await repo.getSurvey(sid('a')))?.access).toBe('invite');
      expect((await repo.getSurvey(sid('b')))?.access).toBe('password');
      expect(Object.fromEntries((await repo.listSurveys()).map((s) => [s.id, s.access]))).toEqual({
        a: 'invite',
        b: 'password',
      });
      await repo.putSurvey(survey('a', { access: 'invite', title: '更新' }));
      expect((await repo.getSurvey(sid('a')))?.title).toBe('更新');
      await repo.putSurvey(survey('a', { access: 'password' }));
      expect((await repo.getSurvey(sid('a')))?.access).toBe('password');
    });

    it('追加・一覧（足した順）・id／token のハッシュで引く。別のアンケートの id では引けない', async () => {
      const repo = await open();
      await repo.putSurvey(survey('a', { access: 'invite' }));
      await repo.putSurvey(survey('b', { access: 'invite' }));
      const first = invite('a', '1', '山田', { expiresAt: '2027-01-01T00:00:00.000Z' });
      const second = invite('a', '0', '佐藤');
      expect(await repo.addInvites([first, second])).toBe(true);
      expect(await repo.addInvites([invite('b', '2', '山田')])).toBe(true); // 名前は、アンケートの中で一意
      expect(await repo.listInvites(sid('a'))).toEqual([first, second]);
      expect(await repo.getInvite(sid('a'), iid('1'))).toEqual(first);
      expect(await repo.getInvite(sid('b'), iid('1'))).toBeUndefined();
      expect(await repo.findInviteByTokenHash('1'.repeat(64))).toEqual(first);
      expect(await repo.findInviteByTokenHash('f'.repeat(64))).toBeUndefined();
      expect(await repo.listInvites(sid('zzz'))).toEqual([]);
    });

    it('一意の制約：名前の重複・token の重複は、1 人も足さずに false（まとめての追加は、全部か、なしか）', async () => {
      const repo = await open();
      await repo.putSurvey(survey('a', { access: 'invite' }));
      expect(await repo.addInvites([invite('a', '1', '山田')])).toBe(true);
      expect(await repo.addInvites([invite('a', '2', '新人'), invite('a', '3', '山田')])).toBe(false);
      expect(await repo.addInvites([invite('a', '4', '別', { tokenHash: '1'.repeat(64) })])).toBe(false);
      expect(await repo.addInvites([invite('a', '5', '同じ'), invite('a', '6', '同じ')])).toBe(false);
      expect((await repo.listInvites(sid('a'))).map((i) => i.name)).toEqual(['山田']);
    });

    it('更新：名前・期限・token・取り消し・開封の記録。名前が重なれば false で、何も変えない（自分の名前は、重ならない）', async () => {
      const repo = await open();
      await repo.putSurvey(survey('a', { access: 'invite' }));
      const a = invite('a', '1', '山田');
      const b = invite('a', '2', '佐藤');
      await repo.addInvites([a, b]);
      const changed = {
        ...a,
        name: '山田 花子',
        tokenHash: '9'.repeat(64),
        tokenVersion: 2,
        revokedAt: '2026-12-07T00:00:00.000Z',
        expiresAt: '2027-01-01T00:00:00.000Z',
      };
      expect(await repo.updateInvite(changed)).toBe(true);
      expect(await repo.getInvite(sid('a'), a.id)).toEqual(changed);
      expect(await repo.findInviteByTokenHash('1'.repeat(64))).toBeUndefined();
      expect(await repo.findInviteByTokenHash('9'.repeat(64))).toEqual(changed);
      expect(await repo.updateInvite({ ...changed, name: '佐藤' })).toBe(false);
      expect((await repo.getInvite(sid('a'), a.id))?.name).toBe('山田 花子');
      expect(await repo.updateInvite({ ...b, expiresAt: null })).toBe(true);
    });

    it('開いた記録：初めて・最後・回数。ない招待者は、何もしない', async () => {
      const repo = await open();
      await repo.putSurvey(survey('a', { access: 'invite' }));
      await repo.addInvites([invite('a', '1', '山田')]);
      await repo.recordInviteOpen(sid('a'), iid('1'), '2026-12-06T01:00:00.000Z');
      await repo.recordInviteOpen(sid('a'), iid('1'), '2026-12-06T02:00:00.000Z');
      expect(await repo.getInvite(sid('a'), iid('1'))).toMatchObject({
        firstOpenedAt: '2026-12-06T01:00:00.000Z',
        lastOpenedAt: '2026-12-06T02:00:00.000Z',
        openCount: 2,
      });
      await repo.recordInviteOpen(sid('a'), iid('9'), '2026-12-06T03:00:00.000Z');
      expect(await repo.listInvites(sid('a'))).toHaveLength(1);
    });

    it('回答（pid＝招待者の ID）の保存と、回答の印。招待者の削除は、その人の回答も消す。ほかの人は、残る', async () => {
      const repo = await open();
      await repo.putSurvey(survey('a', { access: 'invite' }));
      await repo.addInvites([invite('a', '1', '山田'), invite('a', '2', '佐藤')]);
      const mine = pidOfInvite(iid('1'));
      await repo.putResponse({ ...response('a', '1'), pid: mine, submittedAt: '2026-12-06T05:00:00.000Z' });
      await repo.putResponse({ ...response('a', '1'), pid: pidOfInvite(iid('2')) });
      expect((await repo.getResponse(sid('a'), mine))?.pid).toBe(mine);
      expect((await repo.listResponseMarks(sid('a'))).map((m) => [m.pid, m.submittedAt])).toEqual([
        [mine, '2026-12-06T05:00:00.000Z'],
        [pidOfInvite(iid('2')), null],
      ]);
      await repo.deleteInvite(sid('a'), iid('1'));
      expect(await repo.getInvite(sid('a'), iid('1'))).toBeUndefined();
      expect(await repo.getResponse(sid('a'), mine)).toBeUndefined();
      expect((await repo.listInvites(sid('a'))).map((i) => i.name)).toEqual(['佐藤']);
      expect(await repo.listResponses(sid('a'))).toHaveLength(1);
    });

    it('アンケートの削除は、招待者・入り方の行も消す（別のアンケートの招待者は、残る）', async () => {
      const repo = await open();
      await repo.putSurvey(survey('a', { access: 'invite' }));
      await repo.putSurvey(survey('b', { access: 'invite' }));
      await repo.addInvites([invite('a', '1', '山田'), invite('b', '2', '山田')]);
      await repo.deleteSurvey(sid('a'));
      expect(await repo.listInvites(sid('a'))).toEqual([]);
      expect(await repo.findInviteByTokenHash('1'.repeat(64))).toBeUndefined();
      expect(await repo.listInvites(sid('b'))).toHaveLength(1);
      // 同じ id で作り直しても、前の入り方は、残らない
      await repo.putSurvey(survey('a'));
      expect((await repo.getSurvey(sid('a')))?.access).toBe('password');
    });
  });

  describe('API キー（/mcp）', () => {
    it('追加・一覧（足した順）・ハッシュで引く。ハッシュが重なれば false で、足さない', async () => {
      const repo = await open();
      const a = apiKey('1', { scope: 'read', expiresAt: '2027-01-01T00:00:00.000Z' });
      const b = apiKey('2');
      expect(await repo.addApiKey(a)).toBe(true);
      expect(await repo.addApiKey(b)).toBe(true);
      expect(await repo.addApiKey(apiKey('3', { keyHash: '1'.repeat(64) }))).toBe(false);
      expect(await repo.listApiKeys()).toEqual([a, b]);
      expect(await repo.findApiKeyByHash('1'.repeat(64))).toEqual(a);
      expect(await repo.findApiKeyByHash('f'.repeat(64))).toBeUndefined();
    });

    it('最後に使った時刻を残す。削除すると、引けなくなる（ないものは false）', async () => {
      const repo = await open();
      const a = apiKey('1');
      await repo.addApiKey(a);
      await repo.touchApiKey(a.id, '2026-12-06T05:00:00.000Z');
      expect((await repo.findApiKeyByHash('1'.repeat(64)))?.lastUsedAt).toBe('2026-12-06T05:00:00.000Z');
      await repo.touchApiKey(must(parseApiKeyId(`key_${'9'.repeat(32)}`)), '2026-12-06T06:00:00.000Z');
      expect(await repo.listApiKeys()).toHaveLength(1);
      expect(await repo.deleteApiKey(a.id)).toBe(true);
      expect(await repo.deleteApiKey(a.id)).toBe(false);
      expect(await repo.findApiKeyByHash('1'.repeat(64))).toBeUndefined();
      expect(await repo.listApiKeys()).toEqual([]);
    });
  });
});

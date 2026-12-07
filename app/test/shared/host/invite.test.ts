// 招待者のドメイン：状態の導出の表・名前の検査・token・クッキーの署名。
import { describe, expect, it } from 'vitest';
import {
  createInviteSigner,
  createPassSigner,
  hashInviteToken,
  type InvitePass,
  inviteDeadline,
  inviteStatus,
  inviteUrl,
  isInviteTokenFormat,
  newInviteId,
  newInviteToken,
  parseInviteId,
  parseInviteName,
  parsePid,
  parseRid,
  parseStoredPid,
  parseSurveyId,
  pidOfInvite,
  type ResponseMark,
  ridOf,
  type StoredInvite,
  tallyInvites,
} from '../../../src/shared';
import { seededRandom } from '../../host/harness';

const must = <T>(r: { ok: true; value: T } | { ok: false; errors: readonly unknown[] }): T => {
  if (!r.ok) throw new Error('parse に失敗');
  return r.value;
};
const NOW = '2026-12-06T12:00:00.000Z';
const PAST = '2026-12-05T00:00:00.000Z';
const FUTURE = '2026-12-07T00:00:00.000Z';

const invite = (extra: Partial<StoredInvite> = {}): StoredInvite => ({
  id: must(parseInviteId(`inv_${'1'.repeat(32)}`)),
  surveyId: must(parseSurveyId('ops')),
  name: '山田',
  tokenHash: 'h',
  tokenVersion: 1,
  createdAt: PAST,
  expiresAt: null,
  firstOpenedAt: null,
  lastOpenedAt: null,
  openCount: 0,
  revokedAt: null,
  ...extra,
});
const mark = (submittedAt: string | null): ResponseMark => ({
  pid: pidOfInvite(invite().id),
  startedAt: PAST,
  submittedAt,
});

describe('招待者の状態（導出）：revoked → submitted → expired → answering → opened → unopened', () => {
  const opened = { firstOpenedAt: PAST, lastOpenedAt: PAST, openCount: 1 };
  // [名前, 招待者, 回答の印, アンケートの期限, 期待]
  const table: [string, Partial<StoredInvite>, ResponseMark | undefined, string | null, string][] = [
    ['未開封', {}, undefined, null, 'unopened'],
    ['開いた', opened, undefined, null, 'opened'],
    ['回答を始めた（未提出）', opened, mark(null), null, 'answering'],
    ['提出済み', opened, mark(NOW), null, 'submitted'],
    ['取り消し＞提出済み', { ...opened, revokedAt: PAST }, mark(NOW), null, 'revoked'],
    ['取り消し＞期限切れ', { revokedAt: PAST, expiresAt: PAST }, undefined, null, 'revoked'],
    ['提出済みは、招待者の期限が過ぎても submitted', { ...opened, expiresAt: PAST }, mark(PAST), null, 'submitted'],
    ['提出済みは、アンケートの期限が過ぎても submitted', opened, mark(PAST), PAST, 'submitted'],
    ['未開封でも、招待者の期限が過ぎれば expired', { expiresAt: PAST }, undefined, null, 'expired'],
    ['開いただけでも、アンケートの期限が過ぎれば expired', opened, undefined, PAST, 'expired'],
    ['回答中でも、期限が過ぎれば expired', { ...opened, expiresAt: PAST }, mark(null), null, 'expired'],
    ['招待者の期限が未来でも、アンケートの期限が過ぎれば expired', { expiresAt: FUTURE }, undefined, PAST, 'expired'],
    ['アンケートの期限が未来でも、招待者の期限が過ぎれば expired', { expiresAt: PAST }, undefined, FUTURE, 'expired'],
    ['期限が、ちょうどいま：expired', { expiresAt: NOW }, undefined, null, 'expired'],
    ['期限が未来：期限なしと同じ', { expiresAt: FUTURE, ...opened }, mark(null), FUTURE, 'answering'],
  ];
  it.each(table)('%s', (_name, extra, m, deadline, expected) => {
    expect(inviteStatus(invite(extra), m, { deadline }, NOW)).toBe(expected);
  });

  it('実効の期限は、早いほう（片方だけなら、それ）', () => {
    expect(inviteDeadline({ deadline: null }, { expiresAt: null })).toBeNull();
    expect(inviteDeadline({ deadline: FUTURE }, { expiresAt: null })).toBe(FUTURE);
    expect(inviteDeadline({ deadline: null }, { expiresAt: PAST })).toBe(PAST);
    expect(inviteDeadline({ deadline: FUTURE }, { expiresAt: PAST })).toBe(PAST);
    expect(inviteDeadline({ deadline: PAST }, { expiresAt: FUTURE })).toBe(PAST);
  });

  it('内訳：状態ごとの人数と合計', () => {
    expect(tallyInvites(['opened', 'opened', 'revoked', 'submitted'])).toEqual({
      total: 4,
      unopened: 0,
      opened: 2,
      answering: 0,
      submitted: 1,
      revoked: 1,
      expired: 0,
    });
  });
});

describe('名前', () => {
  it('前後の空白を除く。1〜60 文字（コードポイント）。内側の空白・記号・絵文字・日本語は、使える', () => {
    expect(parseInviteName('  山田 太郎 ')).toEqual({ ok: true, value: '山田 太郎' });
    expect(parseInviteName('a'.repeat(60)).ok).toBe(true);
    expect(parseInviteName('😀'.repeat(60)).ok).toBe(true);
    expect(parseInviteName('😀'.repeat(61)).ok).toBe(false);
    expect(parseInviteName('a'.repeat(61)).ok).toBe(false);
    expect(parseInviteName("O'Brien <a&b>").ok).toBe(true);
  });

  it('空・空白だけ・文字列でない・制御文字・改行・タブ・見えない文字・向きの上書きは、通らない', () => {
    for (const bad of [
      '',
      '   ',
      '\t',
      'a\nb',
      'a\tb',
      'a\u0000b',
      'a\u202eb',
      'a\u200bb',
      'a\u2028b',
      'a\ufeffb',
      42,
      null,
      undefined,
      {},
    ]) {
      expect(parseInviteName(bad).ok, String(JSON.stringify(bad))).toBe(false);
    }
  });
});

describe('token・ID', () => {
  it('token は 43 文字の base64url。毎回違う。ハッシュは、token と別の値で、決まっている', async () => {
    const random = seededRandom(3);
    const a = newInviteToken(random);
    const b = newInviteToken(random);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(isInviteTokenFormat(a)).toBe(true);
    expect(isInviteTokenFormat(`${a}x`)).toBe(false);
    expect(isInviteTokenFormat(a.slice(1))).toBe(false);
    expect(isInviteTokenFormat(`${a.slice(1)}+`)).toBe(false);
    const hash = await hashInviteToken(a);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await hashInviteToken(a));
    expect(hash).not.toBe(await hashInviteToken(b));
    expect(hash).not.toContain(a);
    expect(inviteUrl('https://x.example', 'ops', a)).toBe(`https://x.example/s/ops/i/${a}`);
  });

  it('招待者の ID は inv_＋32 桁。回答の pid・rid として、そのまま使える。回答者の cookie の pid には、ならない', () => {
    const id = newInviteId(seededRandom(5));
    expect(id).toMatch(/^inv_[0-9a-f]{32}$/);
    const pid = pidOfInvite(id);
    expect(pid).toBe(id);
    expect(parseStoredPid(pid).ok).toBe(true);
    expect(parsePid(pid).ok).toBe(false);
    expect(ridOf(pid)).toBe(id);
    expect(parseRid(id).ok).toBe(true);
    expect(parseRid('0123abcd').ok).toBe(true);
    expect(ridOf(must(parsePid('a'.repeat(32))))).toBe('aaaaaaaa');
    expect(parseInviteId('inv_xyz').ok).toBe(false);
    expect(parseInviteId(`inv_${'A'.repeat(32)}`).ok).toBe(false);
    expect(parseInviteId(`${id}0`).ok).toBe(false);
  });
});

describe('招待のクッキー', () => {
  const now = Date.parse(NOW);
  const pass: InvitePass = { sid: must(parseSurveyId('ops')), iid: invite().id, tv: 3, iat: now };
  const signer = createInviteSigner('secret-secret-secret-secret');

  it('署名して、検証できる。別の鍵・改ざん・期限（30 日）・未来は、通らない', async () => {
    const token = await signer.sign(pass);
    expect(await signer.verify(token, now)).toEqual(pass);
    expect(await createInviteSigner('another-secret-another-secret').verify(token, now)).toBeUndefined();
    const [payload = '', mac = ''] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ t: 'invite', ...pass, tv: 99 })).toString('base64url');
    expect(await signer.verify(`${forged}.${mac}`, now)).toBeUndefined();
    expect(await signer.verify(`${payload}.`, now)).toBeUndefined();
    expect(await signer.verify('', now)).toBeUndefined();
    expect(await signer.verify(token, now + 30 * 24 * 3600 * 1000)).toEqual(pass);
    expect(await signer.verify(token, now + 30 * 24 * 3600 * 1000 + 1)).toBeUndefined();
    expect(await signer.verify(await signer.sign({ ...pass, iat: now + 3600 * 1000 }), now)).toBeUndefined();
  });

  it('パスワードのクッキーと、互いに流用できない（同じ鍵でも）', async () => {
    const secret = 'secret-secret-secret-secret';
    const password = createPassSigner(secret);
    const invitePass = createInviteSigner(secret);
    const asPassword = await password.sign({ sid: pass.sid, pid: must(parsePid('a'.repeat(32))), pv: 1, iat: now });
    expect(await invitePass.verify(asPassword, now)).toBeUndefined();
    expect(await password.verify(await invitePass.sign(pass), now)).toBeUndefined();
  });
});

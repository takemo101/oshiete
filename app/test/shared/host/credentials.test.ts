// ホスト型の認証の部品：パスワードのハッシュ・署名つきクッキー・管理者の Basic。
import { describe, expect, it } from 'vitest';
import {
  authenticateAdmin,
  createPassSigner,
  generatePassword,
  hashPassword,
  type Pass,
  PBKDF2_ITERATIONS,
  parseAdmins,
  parsePid,
  parseSurveyId,
  verifyPassword,
  webRandom,
} from '../../../src/shared';

const must = <T>(r: { ok: true; value: T } | { ok: false; errors: readonly unknown[] }): T => {
  if (!r.ok) throw new Error('parse に失敗');
  return r.value;
};

describe('パスワード（PBKDF2-SHA256）', () => {
  it('pbkdf2$100000$<塩>$<ハッシュ>。塩は毎回違い、合うものだけが通る', async () => {
    const a = await hashPassword('秘密 ひみつ', webRandom);
    const b = await hashPassword('秘密 ひみつ', webRandom);
    expect(a).toMatch(new RegExp(`^pbkdf2\\$${PBKDF2_ITERATIONS}\\$[0-9a-f]{32}\\$[0-9a-f]{64}$`));
    expect(a).not.toBe(b);
    expect(a).not.toContain('秘密');
    expect(await verifyPassword('秘密 ひみつ', a)).toBe(true);
    expect(await verifyPassword('秘密 ひみつ', b)).toBe(true);
    expect(await verifyPassword('秘密 ひみつ ', a)).toBe(false);
    expect(await verifyPassword('', a)).toBe(false);
  });

  it('読めない保存の形・Workers が受けない回数は、合わない（例外にしない）', async () => {
    const good = await hashPassword('pw', webRandom);
    const [, , salt = '', hash = ''] = good.split('$');
    for (const bad of [
      '',
      'plain',
      `md5$1$${salt}$${hash}`,
      `pbkdf2$0$${salt}$${hash}`,
      `pbkdf2$100001$${salt}$${hash}`,
      `pbkdf2$abc$${salt}$${hash}`,
      `pbkdf2$100000$zz$${hash}`,
      `pbkdf2$100000$${salt}$${hash.slice(2)}`,
      `${good}$extra`,
    ]) {
      expect(await verifyPassword('pw', bad), bad).toBe(false);
    }
  });

  it('作ったパスワードは、4 字ずつ 4 組で、毎回違う', () => {
    const list = new Set(Array.from({ length: 50 }, () => generatePassword(webRandom)));
    expect(list.size).toBe(50);
    for (const p of list) expect(p).toMatch(/^[a-z2-7]{4}(-[a-z2-7]{4}){3}$/);
  });
});

describe('署名つきクッキー（HMAC-SHA256）', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const pass: Pass = { sid: must(parseSurveyId('ops')), pid: must(parsePid('a'.repeat(32))), pv: 3, iat: now };
  const signer = createPassSigner('secret-secret-secret-secret');

  it('署名して、検証できる。別の鍵・改ざん・形の崩れは、通らない', async () => {
    const token = await signer.sign(pass);
    expect(await signer.verify(token, now)).toEqual(pass);
    expect(await createPassSigner('another-secret-another-secret').verify(token, now)).toBeUndefined();
    const [payload = '', mac = ''] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...pass, pv: 99 })).toString('base64url');
    expect(await signer.verify(`${forged}.${mac}`, now)).toBeUndefined();
    expect(await signer.verify(`${payload}.`, now)).toBeUndefined();
    expect(await signer.verify(payload, now)).toBeUndefined();
    expect(await signer.verify(`${payload}.${mac}.x`, now)).toBeUndefined();
    expect(await signer.verify('', now)).toBeUndefined();
    expect(await signer.verify(`${payload}.%%%`, now)).toBeUndefined();
  });

  it('30 日を過ぎたものと、未来に発行されたものは、通らない', async () => {
    const token = await signer.sign(pass);
    expect(await signer.verify(token, now + 30 * 24 * 3600 * 1000)).toEqual(pass);
    expect(await signer.verify(token, now + 30 * 24 * 3600 * 1000 + 1)).toBeUndefined();
    const future = await signer.sign({ ...pass, iat: now + 3600 * 1000 });
    expect(await signer.verify(future, now)).toBeUndefined();
  });

  it('署名が合っていても、中身の形が正しくなければ、通らない', async () => {
    // 同じ鍵で署名した、形の崩れた中身（pid が 16 進でない）
    const bad = await signer.sign({ ...pass, pid: 'not-a-pid' as never });
    expect(await signer.verify(bad, now)).toBeUndefined();
  });
});

describe('管理者の Basic', () => {
  const basic = (u: string, p: string): string => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;

  it('平文・sha256= の行・コメント・空行・読めない行', async () => {
    const hex = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('p:w'))).toString('hex');
    const admins = await parseAdmins(`# コメント\n\nalice:p:w\r\nbob:sha256=${hex}\nbroken\n:nouser\ncarol:\n`);
    expect(admins.map((a) => a.user)).toEqual(['alice', 'bob']);
    expect(await authenticateAdmin(admins, basic('alice', 'p:w'))).toBe('alice');
    expect(await authenticateAdmin(admins, basic('bob', 'p:w'))).toBe('bob');
    expect(await authenticateAdmin(admins, basic('bob', hex))).toBeUndefined();
    expect(await authenticateAdmin(admins, basic('alice', 'p:W'))).toBeUndefined();
    expect(await authenticateAdmin(admins, basic('bob', 'p:w').replace('Basic', 'Bearer'))).toBeUndefined();
    expect(await authenticateAdmin(admins, undefined)).toBeUndefined();
    expect(await authenticateAdmin(admins, 'Basic !!!')).toBeUndefined();
    expect(await authenticateAdmin(admins, `Basic ${Buffer.from('nocolon').toString('base64')}`)).toBeUndefined();
  });

  it('sha256= の形に見えるが 16 進でない行は、パスワードそのもの', async () => {
    const admins = await parseAdmins('dave:sha256=nothex');
    expect(await authenticateAdmin(admins, basic('dave', 'sha256=nothex'))).toBe('dave');
  });
});

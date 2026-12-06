// 回答者の署名つきクッキー `oshiete_s_<id>`：`{sid, pid, pv, iat}` ＋ HMAC-SHA256（シークレット `OSHIETE_SESSION_SECRET`）。
// 形：`<base64url(JSON)>.<base64url(HMAC)>`。別のアンケートのクッキー・パスワードの版（`pv`）が古いクッキー・改ざんは、受けない。
import { parseSurveyId, type SurveyId } from '../ids';
import { isFiniteNumber, isInteger, isObject } from '../json';
import { fromBase64Url, toBase64Url, utf8 } from './encoding';
import { type Pid, parsePid } from './ids';

export interface Pass {
  readonly sid: SurveyId;
  readonly pid: Pid;
  /** パスワードの版（`passwordVersion`） */
  readonly pv: number;
  /** 発行した時刻（ms） */
  readonly iat: number;
}

/** クッキーの有効期間 */
export const PASS_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** 時計のずれの許容 */
const SKEW_MS = 5 * 60 * 1000;

export const passCookieName = (sid: string): string => `oshiete_s_${sid}`;

export interface PassSigner {
  sign(pass: Pass): Promise<string>;
  /** 署名・形・有効期間が正しければ、中身。そうでなければ undefined（理由は区別しない） */
  verify(token: string, nowMs: number): Promise<Pass | undefined>;
}

export function createPassSigner(secret: string): PassSigner {
  let key: Promise<CryptoKey> | undefined;
  const hmacKey = (): Promise<CryptoKey> => {
    key ??= crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    return key;
  };
  return {
    async sign(pass) {
      const payload = toBase64Url(utf8(JSON.stringify(pass)));
      const mac = await crypto.subtle.sign('HMAC', await hmacKey(), utf8(payload));
      return `${payload}.${toBase64Url(new Uint8Array(mac))}`;
    },
    async verify(token, nowMs) {
      const [payload, mac, ...rest] = token.split('.');
      if (payload === undefined || mac === undefined || rest.length > 0) return undefined;
      const macBytes = fromBase64Url(mac);
      if (macBytes === undefined) return undefined;
      // `verify` は、定数時間で比べる
      if (!(await crypto.subtle.verify('HMAC', await hmacKey(), macBytes, utf8(payload)))) return undefined;
      const body = fromBase64Url(payload);
      if (body === undefined) return undefined;
      return passOf(new TextDecoder().decode(body), nowMs);
    },
  };
}

/** 署名の済んだ中身を、型つきにする（自分が署名したものでも、形と期間は、検査する） */
function passOf(json: string, nowMs: number): Pass | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    // 署名が合っているのに、JSON でない：自分が作ったものではない。受けない
    return undefined;
  }
  if (!isObject(raw) || !isInteger(raw.pv) || !isFiniteNumber(raw.iat)) return undefined;
  const sid = parseSurveyId(raw.sid);
  const pid = parsePid(raw.pid);
  if (!sid.ok || !pid.ok) return undefined;
  if (raw.iat > nowMs + SKEW_MS || nowMs - raw.iat > PASS_MAX_AGE_SECONDS * 1000) return undefined;
  return { sid: sid.value, pid: pid.value, pv: raw.pv, iat: raw.iat };
}

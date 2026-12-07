// 回答者の署名つきクッキー `oshiete_s_<id>`（パスワード）・`oshiete_i_<id>`（招待）：`{sid, pid, pv, iat}` ＋ HMAC-SHA256（シークレット `OSHIETE_SESSION_SECRET`）。
// 形：`<base64url(JSON)>.<base64url(HMAC)>`。別のアンケートのクッキー・パスワードの版（`pv`）が古いクッキー・改ざんは、受けない。
import { parseSurveyId, type SurveyId } from '../ids';
import { isFiniteNumber, isInteger, isObject } from '../json';
import { fromBase64Url, toBase64Url, utf8 } from './encoding';
import { type InviteId, type Pid, parseInviteId, parsePid } from './ids';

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

/** 署名つきの文字列（`<base64url(本文)>.<base64url(HMAC)>`）。パスワードのクッキーと招待のクッキーが、同じ鍵・同じ形を使う */
interface Sealer {
  seal(text: string): Promise<string>;
  /** 署名が合えば、本文。そうでなければ undefined（理由は区別しない） */
  open(token: string): Promise<string | undefined>;
}

function createSealer(secret: string): Sealer {
  let key: Promise<CryptoKey> | undefined;
  const hmacKey = (): Promise<CryptoKey> => {
    key ??= crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    return key;
  };
  return {
    async seal(text) {
      const payload = toBase64Url(utf8(text));
      const mac = await crypto.subtle.sign('HMAC', await hmacKey(), utf8(payload));
      return `${payload}.${toBase64Url(new Uint8Array(mac))}`;
    },
    async open(token) {
      const [payload, mac, ...rest] = token.split('.');
      if (payload === undefined || mac === undefined || rest.length > 0) return undefined;
      const macBytes = fromBase64Url(mac);
      if (macBytes === undefined) return undefined;
      // `verify` は、定数時間で比べる
      if (!(await crypto.subtle.verify('HMAC', await hmacKey(), macBytes, utf8(payload)))) return undefined;
      const body = fromBase64Url(payload);
      return body === undefined ? undefined : new TextDecoder().decode(body);
    },
  };
}

/** 署名の済んだ中身（JSON）を、オブジェクトにする。自分が署名したものでも、形は検査する */
function jsonObjectOf(text: string): Readonly<Record<string, unknown>> | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // 署名が合っているのに、JSON でない：自分が作ったものではない。受けない
    return undefined;
  }
  return isObject(raw) ? raw : undefined;
}

const freshEnough = (iat: number, nowMs: number): boolean =>
  iat <= nowMs + SKEW_MS && nowMs - iat <= PASS_MAX_AGE_SECONDS * 1000;

export interface PassSigner {
  sign(pass: Pass): Promise<string>;
  /** 署名・形・有効期間が正しければ、中身。そうでなければ undefined（理由は区別しない） */
  verify(token: string, nowMs: number): Promise<Pass | undefined>;
}

export function createPassSigner(secret: string): PassSigner {
  const sealer = createSealer(secret);
  return {
    sign: (pass) => sealer.seal(JSON.stringify(pass)),
    async verify(token, nowMs) {
      const text = await sealer.open(token);
      const raw = text === undefined ? undefined : jsonObjectOf(text);
      if (raw === undefined || !isInteger(raw.pv) || !isFiniteNumber(raw.iat)) return undefined;
      const sid = parseSurveyId(raw.sid);
      const pid = parsePid(raw.pid);
      if (!sid.ok || !pid.ok || !freshEnough(raw.iat, nowMs)) return undefined;
      return { sid: sid.value, pid: pid.value, pv: raw.pv, iat: raw.iat };
    },
  };
}

/** 招待者のクッキー `oshiete_i_<id>` の中身。毎回、保存された招待者の行で、`tv`（token の版）・取り消し・期限を確かめる */
export interface InvitePass {
  readonly sid: SurveyId;
  readonly iid: InviteId;
  /** token の版（`tokenVersion`） */
  readonly tv: number;
  /** 発行した時刻（ms） */
  readonly iat: number;
}

export const inviteCookieName = (sid: string): string => `oshiete_i_${sid}`;

export interface InviteSigner {
  sign(pass: InvitePass): Promise<string>;
  verify(token: string, nowMs: number): Promise<InvitePass | undefined>;
}

/** 目印 `t:"invite"` を付ける：パスワードのクッキーを、招待のクッキーとして使い回せない（形も別） */
export function createInviteSigner(secret: string): InviteSigner {
  const sealer = createSealer(secret);
  return {
    sign: (pass) => sealer.seal(JSON.stringify({ t: 'invite', ...pass })),
    async verify(token, nowMs) {
      const text = await sealer.open(token);
      const raw = text === undefined ? undefined : jsonObjectOf(text);
      if (raw === undefined || raw.t !== 'invite' || !isInteger(raw.tv) || !isFiniteNumber(raw.iat)) return undefined;
      const sid = parseSurveyId(raw.sid);
      const iid = parseInviteId(raw.iid);
      if (!sid.ok || !iid.ok || !freshEnough(raw.iat, nowMs)) return undefined;
      return { sid: sid.value, iid: iid.value, tv: raw.tv, iat: raw.iat };
    },
  };
}

// ホスト型のポート。実装（アダプタ）は外側：host/d1-repository.ts（D1）・server/host-file-repository.ts（ファイル）・memory.ts（テスト）。
import type { SurveyId } from '../ids';
import type { Clock } from '../session';
import type { ApiKeyId, InviteId, Pid } from './ids';
import type { ResponseMark, StoredApiKey, StoredInvite, StoredResponse, StoredSurvey } from './types';

export interface RespondentCounts {
  readonly total: number;
  readonly submitted: number;
  readonly partial: number;
}

/** 総当たり対策：キー（`(sid, IP)` の SHA-256）ごとの、失敗の記録 */
export interface AttemptLog {
  count(key: string, sinceMs: number): Promise<number>;
  record(key: string, atMs: number): Promise<void>;
}

/**
 * 保存先。集約は、アンケート 1 つ（と、その回答）。
 * `putResponse` は、すでにある回答の `startedAt`・提出済みの印（`submittedAt`）を、消さない（途中保存が、同時に来た提出を取り消さない）。
 */
export interface HostRepository {
  getSurvey(id: SurveyId): Promise<StoredSurvey | undefined>;
  listSurveys(): Promise<readonly StoredSurvey[]>;
  /** 公開・更新・状態の変更 */
  putSurvey(s: StoredSurvey): Promise<void>;
  /** 回答も消す */
  deleteSurvey(id: SurveyId): Promise<void>;
  getResponse(id: SurveyId, pid: Pid): Promise<StoredResponse | undefined>;
  putResponse(r: StoredResponse): Promise<void>;
  /** 複数の回答を、まとめて書く（`putResponse` と同じ規則。D1 は 1 回の呼び出し＝取り込みで、呼び出しの数を抑える） */
  putResponses(list: readonly StoredResponse[]): Promise<void>;
  listResponses(id: SurveyId): Promise<readonly StoredResponse[]>;
  /** 回答の人数（一覧用。回答の中身を読まない） */
  countResponses(id: SurveyId): Promise<RespondentCounts>;
  deleteResponse(id: SurveyId, pid: Pid): Promise<void>;
  /** 回答の印（pid・始めた時刻・提出の時刻）だけ。招待者の状態の導出用 */
  listResponseMarks(id: SurveyId): Promise<readonly ResponseMark[]>;

  /* ---- 招待者（`access: 'invite'`）---- */
  /** 作成順 */
  listInvites(id: SurveyId): Promise<readonly StoredInvite[]>;
  getInvite(id: SurveyId, invite: InviteId): Promise<StoredInvite | undefined>;
  /** token のハッシュで引く（全アンケートで一意） */
  findInviteByTokenHash(tokenHash: string): Promise<StoredInvite | undefined>;
  /** まとめて作る。名前（アンケートの中）・token のハッシュが重なれば、1 人も作らず false */
  addInvites(invites: readonly StoredInvite[]): Promise<boolean>;
  /** 名前・token・期限・取り消し・開封の記録を、まとめて差し替える。名前が重なれば、何もせず false */
  updateInvite(invite: StoredInvite): Promise<boolean>;
  /** 開いた記録（初めて・最後・回数）。招待者がいなければ、何もしない */
  recordInviteOpen(id: SurveyId, invite: InviteId, at: string): Promise<void>;
  /** 招待者と、その人の回答を消す */
  deleteInvite(id: SurveyId, invite: InviteId): Promise<void>;

  /* ---- API キー（`/mcp`）---- */
  /** 作成順 */
  listApiKeys(): Promise<readonly StoredApiKey[]>;
  /** 秘密のハッシュで引く（一意） */
  findApiKeyByHash(keyHash: string): Promise<StoredApiKey | undefined>;
  /** 足す。ハッシュが重なれば、足さずに false */
  addApiKey(key: StoredApiKey): Promise<boolean>;
  /** 消す（すぐ使えなくなる）。あれば true */
  deleteApiKey(id: ApiKeyId): Promise<boolean>;
  /** 最後に使った時刻 */
  touchApiKey(id: ApiKeyId, at: string): Promise<void>;
  readonly attempts: AttemptLog;
}

/** 乱数（暗号用）。Workers・Node とも `crypto.getRandomValues` */
export interface RandomSource {
  bytes(length: number): Uint8Array<ArrayBuffer>;
}

export const webRandom: RandomSource = {
  bytes(length) {
    return crypto.getRandomValues(new Uint8Array(length));
  },
};

/** ユースケースが使うものの束 */
export interface HostCore {
  readonly repo: HostRepository;
  readonly clock: Clock;
  readonly random: RandomSource;
}

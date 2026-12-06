// ホスト型のポート。実装（アダプタ）は外側：host/d1-repository.ts（D1）・server/host-file-repository.ts（ファイル）・memory.ts（テスト）。
import type { SurveyId } from '../ids';
import type { Clock } from '../session';
import type { Pid } from './ids';
import type { StoredResponse, StoredSurvey } from './types';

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
  listResponses(id: SurveyId): Promise<readonly StoredResponse[]>;
  /** 回答の人数（一覧用。回答の中身を読まない） */
  countResponses(id: SurveyId): Promise<RespondentCounts>;
  deleteResponse(id: SurveyId, pid: Pid): Promise<void>;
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

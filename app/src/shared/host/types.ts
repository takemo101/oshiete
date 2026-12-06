// ホスト型の保存する値（docs/design.md「ホスト型」の `StoredSurvey`・`StoredResponse`）。
import type { AnswerSheet } from '../answers';
import type { SurveyHash, SurveyId } from '../ids';
import type { Pid, PublishStatus, Share } from './ids';

export interface StoredSurvey {
  readonly id: SurveyId;
  readonly title: string;
  readonly share: Share;
  /** 管理者の定義（intent を含む。`parseSurvey` を通した、画像は埋め込み済みの生の JSON） */
  readonly definition: unknown;
  readonly hash: SurveyHash;
  readonly status: PublishStatus;
  /** 参照のみ（`closed`）にするときの、回答者に出す一言 */
  readonly closeMessage: string;
  /** ISO 8601。過ぎたら、`open` は参照のみとして扱う（`effectiveStatus`） */
  readonly deadline: string | null;
  /** `pbkdf2$100000$<塩 hex>$<hash hex>`。null＝パスワードなし */
  readonly passwordHash: string | null;
  readonly passwordVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredResponse {
  readonly surveyId: SurveyId;
  readonly pid: Pid;
  readonly sheet: AnswerSheet;
  readonly startedAt: string;
  readonly updatedAt: string;
  /** null＝途中 */
  readonly submittedAt: string | null;
}

export const isExpired = (s: Pick<StoredSurvey, 'status' | 'deadline'>, now: string): boolean =>
  s.status === 'open' && s.deadline !== null && Date.parse(s.deadline) <= Date.parse(now);

/** 回答者から見た状態：`hidden`＞`closed`（または期限切れ）＞`open` */
export const effectiveStatus = (s: Pick<StoredSurvey, 'status' | 'deadline'>, now: string): PublishStatus =>
  s.status === 'open' && isExpired(s, now) ? 'closed' : s.status;

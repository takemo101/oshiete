// ホスト型の保存する値（docs/design.md「ホスト型」の `StoredSurvey`・`StoredResponse`）。
import type { AnswerSheet } from '../answers';
import type { SurveyHash, SurveyId } from '../ids';
import type { Access, ApiKeyId, InviteId, KeyScope, Pid, PublishStatus, Share } from './ids';

export interface StoredSurvey {
  readonly id: SurveyId;
  readonly title: string;
  readonly share: Share;
  /** 入り方。`invite` のとき、`passwordHash` は、誰も知らないランダムな値（古い Worker に戻っても、誰でも開ける状態にならない保険） */
  readonly access: Access;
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

/** 招待者。`token`（URL の秘密）は、ハッシュ（SHA-256 の 16 進）だけを持つ */
export interface StoredInvite {
  readonly id: InviteId;
  readonly surveyId: SurveyId;
  /** 1〜60 文字。アンケートの中で一意 */
  readonly name: string;
  readonly tokenHash: string;
  /** 再発行・取り消しで上がる */
  readonly tokenVersion: number;
  readonly createdAt: string;
  /** 招待者ごとの期限（ISO）。null なら、アンケートの期限に従う */
  readonly expiresAt: string | null;
  readonly firstOpenedAt: string | null;
  readonly lastOpenedAt: string | null;
  readonly openCount: number;
  readonly revokedAt: string | null;
}

/** 回答の印だけ（招待者の状態の導出用。回答の中身は読まない） */
export interface ResponseMark {
  readonly pid: Pid;
  readonly startedAt: string;
  readonly submittedAt: string | null;
}

/** API キー（`/mcp` に入る）。秘密（`osk_…`）は、ハッシュ（SHA-256 の 16 進）だけを持つ */
export interface StoredApiKey {
  readonly id: ApiKeyId;
  /** 用途のメモ（1〜60 文字） */
  readonly name: string;
  readonly keyHash: string;
  /** 一覧に出す、識別用の先頭（`osk_` ＋ 6 文字） */
  readonly prefix: string;
  readonly scope: KeyScope;
  readonly createdAt: string;
  /** ISO。null＝無期限 */
  readonly expiresAt: string | null;
  readonly lastUsedAt: string | null;
}

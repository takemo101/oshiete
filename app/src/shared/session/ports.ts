// ポート（ユースケースが定義するインターフェース）。実装（アダプタ）は外側：server/（保存・通知）・cli/（ブラウザを開く）。
// テストは、インメモリ・偽物に差し替える（docs/design-principles.md の 9・10）。
import type { SurveyId } from '../ids';
import type { Session } from './session';

/** セッションの名前。survey の `id` と同じ（`.oshiete/<session>/` のディレクトリ名にもなる） */
export type SessionId = SurveyId;

/**
 * `Session`（集約）の入出力。集約を丸ごと読み、丸ごと書く。`update`・`insert`・ドメイン操作の名前は、持たない。
 * 同期：ファイルの読み書きは、短い（docs/design-principles.md の 11）。
 */
export interface SessionRepository {
  findById(id: SessionId): Session | undefined;
  store(session: Session): void;
}

/**
 * 同じセッションの、「読む → 変える → 書く」を、1 つずつにする（別のプロセスの CLI とも）。
 * `exclusive` の中で `findById` → `store` する。楽観ロックは使わない。
 */
export interface SessionLock {
  exclusive<T>(id: SessionId, fn: () => Promise<T> | T): Promise<T>;
}

export interface Clock {
  /** ISO 8601（UTC） */
  now(): string;
}

/** 画面（SSE を受けているブラウザ）へ知らせる出来事 */
export type ScreenEvent = 'survey' | 'closed';

export interface Notifier {
  /** 知らせた（サーバーに届いた）か。サーバーが動いていなければ false（ファイルは書き込み済み。画面は、開いたときに読む） */
  notify(id: SessionId, events: readonly ScreenEvent[]): Promise<boolean>;
}

/** ユースケースが使うものの束 */
export interface SessionDeps {
  readonly sessions: SessionRepository;
  readonly lock: SessionLock;
  readonly clock: Clock;
  readonly notifier: Notifier;
}

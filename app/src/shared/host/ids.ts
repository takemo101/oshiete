// ホスト型の値：匿名の回答者 ID（`Pid`）・共有のしかた・公開の状態。
import type { Brand } from '../ids';
import { fail, ok, type Result } from '../result';

/** 匿名の回答者 ID（ランダムな 16 バイトの 16 進）。クッキーにだけ置く。名前・IP とは、結びつけない */
export type Pid = Brand<string, 'Pid'>;

const PID = /^[0-9a-f]{32}$/;
export const parsePid = (s: unknown): Result<Pid, string> =>
  typeof s === 'string' && PID.test(s) ? ok(s as Pid) : fail('32 桁の 16 進');

/** 共同回答の 1 件の回答（`StoredResponse`）の `pid`。回答者のクッキーには、入らない（`parsePid` は、受けない） */
export const ROOM_PID = 'room' as Pid;
/** 保存された `pid`：回答者の ID か、共同回答の `room` */
export const parseStoredPid = (s: unknown): Result<Pid, string> => (s === ROOM_PID ? ok(ROOM_PID) : parsePid(s));

/** 回答者の目印（`pid` の先頭 8 文字）。管理画面・回答ファイルの名前に使う */
export type Rid = Brand<string, 'Rid'>;
const RID = /^[0-9a-f]{8}$/;
export const parseRid = (s: unknown): Result<Rid, string> =>
  typeof s === 'string' && RID.test(s) ? ok(s as Rid) : fail('8 桁の 16 進');
export const ridOf = (pid: Pid): Rid => pid.slice(0, 8) as Rid;

/** 'distribute' 配布（おのおの匿名で回答）・'collaborate' 共同回答（1 つの回答を全員で編集。フェーズ 2） */
export const SHARES = ['distribute', 'collaborate'] as const;
export type Share = (typeof SHARES)[number];

/** 'open' 公開中・'closed' 参照のみ（公開停止）・'hidden' 閲覧禁止 */
export const PUBLISH_STATUSES = ['open', 'closed', 'hidden'] as const;
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];

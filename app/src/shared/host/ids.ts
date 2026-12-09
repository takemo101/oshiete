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
/** 招待者の ID（`inv_` ＋ ランダムな 16 バイトの 16 進）。招待のアンケートでは、回答の `pid` にもなる（記名）。URL の秘密（token）とは、別のもの */
export type InviteId = Brand<string, 'InviteId'>;
const INVITE_ID = /^inv_[0-9a-f]{32}$/;
export const parseInviteId = (s: unknown): Result<InviteId, string> =>
  typeof s === 'string' && INVITE_ID.test(s) ? ok(s as InviteId) : fail('inv_ ＋ 32 桁の 16 進');
/** 招待者の回答の `pid` */
export const pidOfInvite = (id: InviteId): Pid => id as string as Pid;

/** 取り込んだ回答（管理者が、回答ファイルから足したもの）の `pid`：`imp_` ＋ 回答ファイルの内容から決まる 32 桁の 16 進。同じファイルは、同じ `pid` */
const IMPORTED_PID = /^imp_[0-9a-f]{32}$/;
export const parseImportedPid = (s: unknown): Result<Pid, string> =>
  typeof s === 'string' && IMPORTED_PID.test(s) ? ok(s as Pid) : fail('imp_ ＋ 32 桁の 16 進');
export const isImportedPid = (pid: string): boolean => IMPORTED_PID.test(pid);

/** 保存された `pid`：回答者の ID・共同回答の `room`・招待者の ID（`inv_…`）・取り込んだ回答（`imp_…`） */
export function parseStoredPid(s: unknown): Result<Pid, string> {
  if (s === ROOM_PID) return ok(ROOM_PID);
  const imported = parseImportedPid(s);
  if (imported.ok) return imported;
  const invite = parseInviteId(s);
  return invite.ok ? ok(pidOfInvite(invite.value)) : parsePid(s);
}

/** 回答者の目印（`pid` の先頭 8 文字）。管理画面・回答ファイルの名前に使う */
export type Rid = Brand<string, 'Rid'>;
const RID = /^(?:[0-9a-f]{8}|inv_[0-9a-f]{32}|imp_[0-9a-f]{32})$/;
export const parseRid = (s: unknown): Result<Rid, string> =>
  typeof s === 'string' && RID.test(s) ? ok(s as Rid) : fail('8 桁の 16 進（招待者は inv_・取り込みは imp_ ＋ 32 桁）');
/** 招待者の回答は、招待者の ID そのもの（先頭 8 文字だと、1000 人で衝突する） */
/** 招待者・取り込みの回答は、`pid` そのもの（先頭 8 文字だと、衝突する） */
export const ridOf = (pid: Pid): Rid =>
  (pid.startsWith('inv_') || pid.startsWith('imp_') ? pid : pid.slice(0, 8)) as Rid;

/** 'password' パスワード（既定。配布・共同回答）・'invite' 招待（記名。URL だけで入る。配布とだけ組み合わせる） */
export const ACCESSES = ['password', 'invite'] as const;
export type Access = (typeof ACCESSES)[number];

/** 'distribute' 配布（おのおの匿名で回答）・'collaborate' 共同回答（1 つの回答を全員で編集。フェーズ 2） */
export const SHARES = ['distribute', 'collaborate'] as const;
export type Share = (typeof SHARES)[number];

/** 'open' 公開中・'closed' 参照のみ（公開停止）・'hidden' 閲覧禁止 */
export const PUBLISH_STATUSES = ['open', 'closed', 'hidden'] as const;
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];

/** API キーの ID（`key_` ＋ ランダムな 16 バイトの 16 進）。キーの秘密（`osk_…`）とは、別のもの */
export type ApiKeyId = Brand<string, 'ApiKeyId'>;
const API_KEY_ID = /^key_[0-9a-f]{32}$/;
export const parseApiKeyId = (s: unknown): Result<ApiKeyId, string> =>
  typeof s === 'string' && API_KEY_ID.test(s) ? ok(s as ApiKeyId) : fail('key_ ＋ 32 桁の 16 進');

/** 'full' 全部できる（既定）・'read' 読み取りだけ */
export const KEY_SCOPES = ['full', 'read'] as const;
export type KeyScope = (typeof KEY_SCOPES)[number];

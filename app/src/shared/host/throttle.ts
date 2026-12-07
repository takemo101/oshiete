// 総当たり対策：失敗した試行を、キーごとに、10 分の窓で数える。回数に達したら、（合っていても）受けない。
// キーは `(用途, sid, IP)` の SHA-256（IP そのものは、保存しない。回答とも、結びつけない）。
import { sha256Hex } from './encoding';
import type { AttemptLog } from './ports';

export const THROTTLE_WINDOW_MS = 10 * 60 * 1000;
/** 回答者のパスワード：10 分で 5 回まで */
export const UNLOCK_LIMIT = 5;
/** 管理者の Basic：10 分で 20 回まで（失敗の数） */
export const ADMIN_LIMIT = 20;

export const throttleKey = (
  scope: 'unlock' | 'admin' | 'invite' | 'mcp' | 'mcp-auth',
  sid: string,
  ip: string,
): Promise<string> => sha256Hex(`${scope}\u0000${sid}\u0000${ip}`);

export async function isThrottled(log: AttemptLog, key: string, nowMs: number, limit: number): Promise<boolean> {
  return (await log.count(key, nowMs - THROTTLE_WINDOW_MS)) >= limit;
}

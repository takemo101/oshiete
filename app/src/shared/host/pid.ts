// 匿名の回答者 ID を作る（乱数は、ポートから受ける）。
import { invariant } from '../result';
import { toHex } from './encoding';
import { type Pid, parsePid } from './ids';
import type { RandomSource } from './ports';

/** 新しい匿名の回答者 ID */
export function newPid(random: RandomSource): Pid {
  const pid = parsePid(toHex(random.bytes(16)));
  invariant(pid.ok, '乱数から作った pid が、32 桁の 16 進ではありません');
  return pid.value;
}

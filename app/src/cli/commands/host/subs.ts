// `oshiete host <サブコマンド>` の名前。実行の対応表（index.ts）と、説明（help.ts）が、この名前で型で揃う。

export const HOST_SUBS = [
  'init',
  'deploy',
  'dev',
  'publish',
  'status',
  'pull',
  'export',
  'close',
  'hide',
  'open',
  'password',
  'destroy',
] as const;
export type HostSub = (typeof HOST_SUBS)[number];

export const isHostSub = (s: string | undefined): s is HostSub => HOST_SUBS.some((n) => n === s);

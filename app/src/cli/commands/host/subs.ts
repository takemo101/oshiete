// `oshiete host <サブコマンド>` の名前。実行の対応表（index.ts）と、説明（help.ts）が、この名前で型で揃う。

export const HOST_SUBS = [
  'init',
  'deploy',
  'dev',
  'publish',
  'status',
  'pull',
  'export',
  'import',
  'close',
  'hide',
  'open',
  'password',
  'invite',
  'key',
  'destroy',
] as const;
export type HostSub = (typeof HOST_SUBS)[number];

export const isHostSub = (s: string | undefined): s is HostSub => HOST_SUBS.some((n) => n === s);

/** `host invite <サブコマンド>`（招待者の管理）。対応表（invite.ts）と、型で揃う */
export const INVITE_SUBS = ['add', 'list', 'reissue', 'revoke', 'remove', 'expire', 'rename'] as const;
export type InviteSub = (typeof INVITE_SUBS)[number];

export const isInviteSub = (s: string | undefined): s is InviteSub => INVITE_SUBS.some((n) => n === s);

/** `host key <サブコマンド>`（MCP の API キーの管理）。対応表（key.ts）と、型で揃う */
export const KEY_SUBS = ['add', 'list', 'delete'] as const;
export type KeySub = (typeof KEY_SUBS)[number];

export const isKeySub = (s: string | undefined): s is KeySub => KEY_SUBS.some((n) => n === s);

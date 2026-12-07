// 本物のコマンドの名前（実行の対応表 run.ts の HANDLERS と、ここの説明が、同じ名前で型で揃う）。
export const COMMAND_NAMES = [
  'check',
  'build',
  'export',
  'read',
  'collect',
  'followup',
  'open',
  'poll',
  'watch',
  'pull',
  'apply',
  'status',
  'stop',
  'host',
  'serve',
] as const;
export type CommandName = (typeof COMMAND_NAMES)[number];

export const isCommandName = (s: string): s is CommandName => COMMAND_NAMES.some((n) => n === s);

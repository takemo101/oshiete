// ヘルプ：内部用のコマンド（直接は使わない）。
import type { CommandName } from './names';
import { ROOT_OPT } from './options';
import type { DocBody } from './types';

export const INTERNAL_DOCS: Record<Extract<CommandName, 'serve'>, DocBody> = {
  serve: {
    group: 'internal',
    synopsis: 'serve',
    summary: 'サーバー本体（内部用）',
    usage: 'serve --root <dir>',
    detail: ['open が、自動で起こす。直接は使わない。起動した情報は、.oshiete/.server.json に書く。止めるのは stop。'],
    options: [ROOT_OPT],
    output: ['何も出さない'],
    examples: [],
  },
};

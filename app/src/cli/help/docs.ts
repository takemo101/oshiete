// ヘルプの説明を、ひとまとめにする：ドメイン（offline・ai・host・internal）ごとのデータを、コマンド名の表に合わせる。
import { AI_DOCS } from './ai';
import { HOST_COMMANDS, HOST_ROOT_DOC } from './host';
import { INTERNAL_DOCS } from './internal';
import { COMMAND_NAMES, type CommandName } from './names';
import { OFFLINE_DOCS } from './offline';
import type { CommandDoc, DocBody } from './types';

/** コマンド名ごとの説明（`CommandName` の全部が、揃っていないと、型エラー） */
const DOCS: Record<CommandName, DocBody> = {
  ...OFFLINE_DOCS,
  ...AI_DOCS,
  host: HOST_ROOT_DOC,
  ...INTERNAL_DOCS,
};

export const COMMANDS: readonly CommandDoc[] = COMMAND_NAMES.map((name) => ({ name, ...DOCS[name] }));

export { HOST_COMMANDS };

/** 一覧に出すコマンド（`host` は、サブコマンドごとに出す） */
export const LISTED: readonly CommandDoc[] = [...COMMANDS.filter((c) => c.name !== 'host'), ...HOST_COMMANDS];

export const GROUPS = [
  { id: 'offline', title: 'オフライン（単体 HTML を渡して、回答ファイルを受け取る）' },
  { id: 'ai', title: 'AI モード（同席で、画面を見せながら、何周も回す）' },
  { id: 'host', title: 'ホスト型（Cloudflare にデプロイして、大勢が、オンラインで答える）' },
] as const;

export const TAGLINE = 'oshiete — AI が聞きたいことを、選択式のアンケートにして、答えを受け取るツール';

// ヘルプ：`host invite`・`host key`（秘密を、ファイルにだけ書く管理コマンド）。サブコマンドの説明は、`INVITE_SUBS`・`KEY_SUBS` の表で網羅する（足し忘れは、コンパイルエラー）。
import { INVITE_SUBS, type InviteSub, KEY_SUBS, type KeySub } from '../commands/host/subs';
import {
  CONN_AUTH_OPT,
  DAYS_OPT,
  EXPIRES_OPT,
  FAIL,
  INVITE_AT_OPT,
  INVITE_CLEAR_OPT,
  INVITE_FORCE_OPT,
  INVITE_OUT_OPT,
  INVITE_TO_OPT,
  KEY_EXPIRES_OPT,
  KEY_NAME_OPT,
  KEY_OUT_OPT,
  NAME_INVITE_OPT,
  NAMES_FILE_OPT,
  ROOT_OPT,
  SCOPE_OPT,
  URL_OPT,
  USER_OPT,
} from './options';
import type { SubDocBody } from './types';

/** サブコマンドの、1 行の説明（`  <使い方>  — <要約>`） */
interface SubLine {
  readonly usage: string;
  readonly summary: string;
}

const INVITE_SUB_DOCS: Record<InviteSub, SubLine> = {
  add: {
    usage: 'host invite add <id> (--name <名前> … | --names-file <file>) [--expires <ISO>] --out <file> [--force]',
    summary: '招待者を足し、URL を --out に書く（1 回に 200 人まで。名前の重複は、1 人も作らずに断る）',
  },
  list: { usage: 'host invite list <id>', summary: '招待者の一覧（名前・状態・開封・提出・期限。URL なし）' },
  reissue: {
    usage: 'host invite reissue <id> <名前|inv_…> --out <file> [--force]',
    summary: 'URL を再発行する（古い URL は、すぐ無効。回答は、残る）',
  },
  revoke: { usage: 'host invite revoke <id> <名前|inv_…>', summary: 'URL を無効にする（回答は、残る）' },
  remove: { usage: 'host invite remove <id> <名前|inv_…>', summary: '招待者と、その人の回答を消す' },
  expire: {
    usage: 'host invite expire <id> <名前|inv_…> (--at <ISO> | --clear)',
    summary: '招待者の期限を変える／なくす',
  },
  rename: { usage: 'host invite rename <id> <名前|inv_…> --to <新しい名前>', summary: '名前を変える' },
};

const KEY_SUB_DOCS: Record<KeySub, SubLine> = {
  add: {
    usage: 'host key add --name <名前> [--scope full|read] [--expires <ISO> | --days <n>] --out <file> [--force]',
    summary: 'キーを作り、秘密を --out に書く',
  },
  list: { usage: 'host key list', summary: 'キーの一覧（名前・prefix・権限・期限・最終使用・状態。秘密なし）' },
  delete: {
    usage: 'host key delete <id|名前>',
    summary: 'キーを消す（名前が、複数のキーに一致したら、失敗。id で指定する）',
  },
};

const subLines = <S extends string>(subs: readonly S[], docs: Record<S, SubLine>): string[] =>
  subs.map((s) => `  ${docs[s].usage}  — ${docs[s].summary}`);

export const INVITE_DOC: SubDocBody = {
  synopsis: 'host invite <サブコマンド>',
  summary: '招待者を管理する（招待モード：名前ごとの専用 URL で、本人だけが答える）',
  usage: `host invite <${INVITE_SUBS.join('|')}> <id> …`,
  detail: [
    '招待モード（host publish --access invite）のアンケートの、招待者を管理する。招待者は、名前（1〜60 文字・アンケートの中で一意）と、専用の URL を持つ。回答は、名前に結びつく（記名）。URL を知っている本人だけが、期限まで、答えて・直して・再提出できる。',
    '**URL は、画面（標準出力・標準エラー・エラー文）に、出さない**。add・reissue は、--out <file>（権限 600）にだけ書く（名前<TAB>URL を 1 行ずつ）。出力の JSON に、URL・token は含まれない。安全な場所で扱い、本人にだけ渡す。',
    '招待者は、名前でも、inv_… の id でも指せる（host invite list <id> で見られる）。',
    '',
    ...subLines(INVITE_SUBS, INVITE_SUB_DOCS),
    '',
    '状態：unopened（未開封）・opened（開いた）・answering（回答中）・submitted（提出済み）・expired（期限切れ）・revoked（取り消し）。',
  ],
  options: [
    NAME_INVITE_OPT,
    NAMES_FILE_OPT,
    EXPIRES_OPT,
    INVITE_OUT_OPT,
    INVITE_FORCE_OPT,
    INVITE_AT_OPT,
    INVITE_CLEAR_OPT,
    INVITE_TO_OPT,
    URL_OPT,
    USER_OPT,
    CONN_AUTH_OPT,
    ROOT_OPT,
  ],
  output: [
    'add：{"ok", "id", "count", "out", "names": [], "expiresAt"?, "note"}／reissue：{"ok", "id", "inviteId", "name", "out", "note"}',
    'list：{"ok", "id", "total", "counts": {状態: 人数}, "invites": [{id, name, status, createdAt, expiresAt, firstOpenedAt, lastOpenedAt, openCount, submittedAt, revokedAt}]}',
    'revoke・remove・expire・rename：{"ok", "id", "action", "inviteId", "name", "note"?, "expiresAt"? | "followsSurveyDeadline"?, "newName"?}',
    FAIL,
  ],
  examples: [
    {
      note: '公開して、招待者を足す（URL は、ファイルにだけ）',
      cmd: [
        'oshiete host publish survey.json --share distribute --access invite',
        'oshiete host invite add hearing --name "山田 太郎" --name "鈴木 花子" --out urls.txt',
      ],
    },
    {
      note: '名前の一覧から、期限つきで',
      cmd: [
        'oshiete host invite add hearing --names-file names.txt --expires 2026-12-31T23:59:00+09:00 --out urls.txt',
      ],
    },
    {
      note: '状況を見る・URL を作り直す・取り消す',
      cmd: [
        'oshiete host invite list hearing',
        'oshiete host invite reissue hearing "山田 太郎" --out new.txt',
        'oshiete host invite revoke hearing "山田 太郎"',
      ],
    },
  ],
  see: 'host publish・host pull',
};

export const KEY_DOC: SubDocBody = {
  synopsis: 'host key <サブコマンド>',
  summary: 'MCP の API キーを管理する（AI が、ホストのアンケートを、MCP で扱うための鍵）',
  usage: `host key <${KEY_SUBS.join('|')}> …`,
  detail: [
    'ホストの /mcp（MCP サーバー）に、AI が、Authorization: Bearer <API キー> だけで接続するための、キーを管理する。キーは、複数作れる（1 つのホストに 50 個まで）。有効期限をつけられる（省くと、無期限）。消すと、すぐ使えなくなる。',
    '**キーの秘密（osk_…）は、画面（標準出力・標準エラー・エラー文）に、出さない**。add は、--out <file>（権限 600）にだけ書く。出力の JSON に、秘密は含まれない。一覧にも、秘密は出ない（識別用の prefix だけ）。',
    '権限：full（全部できる。既定）／read（読み取りだけ）。接続は、ほかの host コマンドと同じ（host.json・環境変数。basic か access）。管理者の認証だけで使える（API キーでは、管理 API に入れない）。destroy のバックアップには、キーは含まれない。',
    '',
    ...subLines(KEY_SUBS, KEY_SUB_DOCS),
  ],
  options: [
    KEY_NAME_OPT,
    SCOPE_OPT,
    KEY_EXPIRES_OPT,
    DAYS_OPT,
    KEY_OUT_OPT,
    INVITE_FORCE_OPT,
    URL_OPT,
    USER_OPT,
    CONN_AUTH_OPT,
    ROOT_OPT,
  ],
  output: [
    'add：{"ok", "id", "name", "prefix", "scope", "expiresAt" | "unlimited": true, "out", "note"}',
    'list：{"ok", "total", "keys": [{id, name, prefix, scope, createdAt, expiresAt, lastUsedAt, status: "active"|"expired"}]}   expiresAt・lastUsedAt の null は、無期限・未使用',
    'delete：{"ok", "id", "name", "prefix", "note"}',
    FAIL,
  ],
  examples: [
    {
      note: '30 日だけ使える、読み取り専用のキー（秘密は、ファイルにだけ）',
      cmd: ['oshiete host key add --name "Claude Code" --scope read --days 30 --out key.txt'],
    },
    { note: '一覧・削除', cmd: ['oshiete host key list', 'oshiete host key delete "Claude Code"'] },
  ],
  see: 'host invite',
};

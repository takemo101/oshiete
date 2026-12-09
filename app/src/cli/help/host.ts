// ヘルプ：ホスト型（`host <サブコマンド>`）。Cloudflare にデプロイして、大勢が、オンラインで答える。
import { HOST_SUBS, type HostSub } from '../commands/host/subs';
import { INVITE_DOC, KEY_DOC } from './host-invite';
import {
  ACCESS_AUD_OPT,
  ACCESS_OPT,
  ACCESS_TEAM_OPT,
  ADMINS_FILE_OPT,
  BACKUP_OPT,
  CONFIRM_OPT,
  CONN_AUTH_OPT,
  DEADLINE_OPT,
  DEPLOY_AUTH_OPT,
  DIR_OPT,
  DRY_RUN_OPT,
  EXPORT_FORCE_OPT,
  EXPORT_OUT_OPT,
  FAIL,
  HTML_OPT,
  IMPORT_DRY_RUN_OPT,
  INIT_FORCE_OPT,
  KEEP_DATA_OPT,
  MESSAGE_OPT,
  NAME_OPT,
  NO_BACKUP_OPT,
  NO_PASSWORD_OPT,
  OPEN_DEADLINE_OPT,
  PASSWORD_OPT,
  PORT_OPT,
  PUBLISH_FORCE_OPT,
  PULL_CSV_OPT,
  PULL_OUT_OPT,
  ROOT_OPT,
  SHARE_OPT,
  URL_OPT,
  USER_OPT,
} from './options';
import type { CommandGroup, DocBody, SubDocBody } from './types';

/** `host <サブコマンド>` の説明（HOST_SUBS と、同じ名前が、型で揃う） */
export const HOST_DOCS: Record<HostSub, SubDocBody> = {
  init: {
    synopsis: 'host init',
    summary: 'oshiete-host/ を作る（Worker・スキーマ・画面・wrangler.jsonc）',
    usage: 'host init [--dir oshiete-host] [--name <Worker 名>] [--force]',
    detail: [
      'skills の host/ から、<root>/oshiete-host/ を作る（worker.js・schema.sql・public/・wrangler.jsonc・.gitignore）。リポジトリに、コミットしてよい（パスワード・秘密は、置かない）。',
      'すでにファイルがあるときは、上書きしない。--force は、worker.js・schema.sql・public/ を、新しい版に更新する（wrangler.jsonc の名前・database_id は、残す）。',
    ],
    options: [DIR_OPT, NAME_OPT, INIT_FORCE_OPT, ROOT_OPT],
    output: ['{"ok", "dir", "name", "files": [], "kept": [], "next": [次の手順…]}', FAIL],
    examples: [
      { note: '作る', cmd: ['oshiete host init', 'oshiete host init --name my-survey --dir infra/oshiete-host'] },
    ],
    see: 'host deploy',
  },
  deploy: {
    synopsis: 'host deploy',
    summary: 'wrangler で、D1 の作成 → スキーマ → シークレット → デプロイ',
    usage:
      'host deploy [--dir oshiete-host] [--auth basic|access] [--access-team <名前>] [--access-aud <値>] [--admins-file <path>] [--dry-run]',
    detail: [
      '順に実行する（npx --yes wrangler。Cloudflare に、ログイン済みであること：npx wrangler login、または CLOUDFLARE_API_TOKEN）: d1 create（database_id を wrangler.jsonc に書く。済みなら省く）→ d1 execute --remote（schema.sql）→ secret put OSHIETE_ADMINS → secret put OSHIETE_SESSION_SECRET（初回だけ。ランダムに作る）→ deploy。',
      'シークレットの値は、標準入力で渡す（引数・出力に出さない）。管理者の一覧は、--admins-file か、環境変数 OSHIETE_ADMINS。設定済みなら、再デプロイでは、省ける。',
      'デプロイした URL・認証の方式（auth）は、.oshiete/host.json に保存する。--dry-run は、実行するコマンドと、wrangler.jsonc に書く予定の変数だけを出す（何も、書かない・実行しない）。',
      '--auth access：管理者を、Cloudflare Access で守る（回答者は、アンケートごとのパスワードのまま）。wrangler.jsonc の vars に、OSHIETE_AUTH・OSHIETE_ACCESS_TEAM・OSHIETE_ACCESS_AUD を書く（秘密ではない。コメント・ほかの変数は、そのまま）。シークレット OSHIETE_ADMINS は、メールアドレスと token:<クライアント ID> の行。OSHIETE_HOST_PASSWORD は、いらない。出力の next に、Access のアプリケーション（/admin* と /api/admin/* だけ）の作り方を出す（ダッシュボードの表記は、変わることがある）。',
      '--auth basic（既定）：Basic 認証。access から戻すときは、--auth basic と、管理者の一覧（ユーザー名:パスワード）を渡す。',
    ],
    options: [DIR_OPT, DEPLOY_AUTH_OPT, ACCESS_TEAM_OPT, ACCESS_AUD_OPT, ADMINS_FILE_OPT, DRY_RUN_OPT, ROOT_OPT],
    output: [
      '{"ok", "dir", "url", "auth", "databaseId", "done": [済んだ手順], "notes": [], "warnings": [], "next"?: [access の設定の手順]}   --dry-run は {"ok", "dryRun": true, "auth", "commands": [], "notes": []}',
      FAIL,
    ],
    examples: [
      {
        note: '確かめてから、デプロイ',
        cmd: ['oshiete host deploy --admins-file admins.txt --dry-run', 'oshiete host deploy --admins-file admins.txt'],
      },
      {
        note: '管理者を Cloudflare Access で守る',
        cmd: [
          'oshiete host deploy --auth access --access-team myteam --admins-file admins.txt',
          'oshiete host deploy --auth access --access-team myteam --access-aud <AUD タグ> --admins-file admins.txt',
        ],
      },
    ],
    see: 'host init',
  },
  dev: {
    synopsis: 'host dev',
    summary: '手元（Node）で、同じアプリを動かして試す',
    usage: 'host dev [--port N]',
    detail: [
      '127.0.0.1 で、ホスト型のアプリを動かす（保存は、.oshiete/host-dev/ のファイル）。Cloudflare は、使わない。Ctrl-C で、止まる。',
      '管理者は、環境変数 OSHIETE_ADMINS（1 行に 1 人：ユーザー名:パスワード）。公開は、--url <出た URL> を付けた host publish で、試せる。',
      'Cloudflare Access の動きを試すとき：環境変数 OSHIETE_AUTH=access・OSHIETE_ACCESS_TEAM・OSHIETE_ACCESS_AUD・OSHIETE_ACCESS_JWKS_FILE（手元で作った公開鍵の JWKS のファイル。ネットワークの代わり）を、そのまま渡す。OSHIETE_ADMINS は、メールアドレス・token:<クライアント ID>。JWT は、ヘッダー Cf-Access-Jwt-Assertion か Cookie CF_Authorization で送る。',
    ],
    options: [PORT_OPT, ROOT_OPT],
    output: [
      '起動したら、1 行の JSON：{"ok", "url", "adminUrl", "auth", "user"?, "note", "next"?}（user・next は basic のとき）。止まるまで、動き続ける',
      FAIL,
    ],
    examples: [{ note: '手元で試す', cmd: ['OSHIETE_ADMINS=admin:secret oshiete host dev --port 8787'] }],
    see: 'host publish',
  },
  publish: {
    synopsis: 'host publish <survey.json>',
    summary: '定義を検査して、ホストに公開（更新）する',
    usage:
      'host publish <survey.json> --share distribute|collaborate [--access password|invite] [--password … | --no-password] [--deadline <ISO>] [--force]',
    detail: [
      '定義を検査し（check と同じ）、画像を埋め込んで、ホストへ送る。同じ id なら、更新（回答は残る）。回答用の URL を出す。',
      'パスワードを省くと、ランダムに作り、この出力に 1 回だけ出す（--no-password で、パスワードなし）。回答者に、URL とパスワードを伝える。',
      '回答のあるアンケートの定義が変わると、409 で断る（--force で上書き）。share は、作ったあと変えられない。',
      '--access invite は、招待モード（記名）。パスワードは、使わない。出力に回答用の URL は、出ない：公開したあと、host invite add で招待者を足して、URL をファイルに受け取る。',
    ],
    options: [
      SHARE_OPT,
      ACCESS_OPT,
      PASSWORD_OPT,
      NO_PASSWORD_OPT,
      DEADLINE_OPT,
      PUBLISH_FORCE_OPT,
      URL_OPT,
      USER_OPT,
      CONN_AUTH_OPT,
      ROOT_OPT,
    ],
    output: [
      '{"ok", "id", "share", "access", "created", "url", "hash", "password"?, "questions", "images", "warnings": []}   --access invite は、url・password が付かず、next（招待者の追加）が付く',
      FAIL,
    ],
    examples: [
      {
        note: '配布する（パスワードは、自動で作る）',
        cmd: ['oshiete host publish survey.json --share distribute --deadline 2026-12-31T23:59:00+09:00'],
      },
    ],
    see: 'host pull・host password',
  },
  status: {
    synopsis: 'host status [<id>]',
    summary: 'アンケートの一覧（状態・回答の人数）',
    usage: 'host status [<id>] [--url <URL>] [--user <名前>] [--auth basic|access]',
    detail: [
      '状態：公開中・参照のみ・期限切れ・閲覧禁止（state）。effectiveStatus は、期限を含めた、回答者から見た状態。respondents は、人数（提出済み・途中）。',
    ],
    options: [URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: [
      '{"ok", "surveys": [{id, title, share, status, effectiveStatus, state, expired, deadline, hasPassword, respondents, url, …}]}',
      FAIL,
    ],
    examples: [
      { note: '一覧', cmd: ['oshiete host status'] },
      { note: '1 つ', cmd: ['oshiete host status hearing'] },
    ],
  },
  pull: {
    synopsis: 'host pull <id>',
    summary: '回答を、回答ファイル（<rid>.md）で書き出す',
    usage: 'host pull <id> [--out <dir>] [--csv <file>]',
    detail: [
      '回答者ごとに、<out>/<rid>.md（回答ファイル）を書く。そのまま oshiete collect <out> に渡せる。--csv で、全員分の表（1 行が 1 人）も書く。',
      '以前に書いたファイルは、消さない（回答が削除されたときは、手で消す）。',
    ],
    options: [PULL_OUT_OPT, PULL_CSV_OPT, URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: ['{"ok", "id", "out", "count", "submitted", "partial", "files": [], "csv"?}', FAIL],
    examples: [
      {
        note: '集計まで',
        cmd: [
          'oshiete host pull hearing --out answers/ --csv all.csv',
          'oshiete collect answers/ --survey survey.json',
        ],
      },
    ],
    see: 'collect',
  },
  import: {
    synopsis: 'host import <id> <file…>',
    summary: '回答ファイル（.md・.json）を、ホストのアンケートの回答として取り込む',
    usage: 'host import <id> <file…> [--dry-run]',
    detail: [
      'オフラインの HTML（oshiete build）で集まった回答ファイル（.md・.json）を、ホストのアンケートに、匿名の 1 件ずつとして足す。集計・一覧・CSV・host pull に、ほかの回答と同じように出る。ファイルは、シェルの展開に任せる（例: answers/*.md）。',
      '対象は、配布（--share distribute）で、パスワード（--access password）のアンケートだけ（共同回答・招待は、409 で断る）。状態・期限は、問わない。',
      '同じファイルを、もう一度取り込んでも、増えない（duplicates に数える）。別のアンケートの回答ファイル・回答が 1 件もないファイル・.md と .json 以外・読めないファイルは、取り込まず skipped に理由を出す（ほかのファイルは、取り込む）。アンケートの内容が、回答のあとで変わっているときは、取り込めるぶんだけ取り込み、warnings に出す。',
      '200 ファイル・1 ファイル 1MB を超えない範囲で、分けて送る（1 ファイルが 1MB を超えるものは、skipped）。--dry-run で、先に報告だけ見られる。',
    ],
    options: [IMPORT_DRY_RUN_OPT, URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: [
      '{"ok", "id", "dryRun", "imported", "duplicates", "skipped": [{path, reason}], "warnings": [{path, message}], "files": [{path, status: "imported"|"duplicate"|"skipped", respondent?, answered?, reason?}]}   回答の本文は、出さない',
      FAIL,
    ],
    examples: [
      {
        note: '先に報告だけ見て、取り込む',
        cmd: ['oshiete host import hearing answers/*.md --dry-run', 'oshiete host import hearing answers/*.md'],
      },
    ],
    see: 'host pull・build',
  },
  export: {
    synopsis: 'host export <id>',
    summary: '公開した定義（JSON）か、単体 HTML を、手元に書き出す',
    usage: 'host export <id> [--html] [-o <file>] [--force]',
    detail: [
      '既定は、ホストに保存された管理者の定義（intent を含む JSON）。oshiete check・build・host publish に、そのまま渡せる。',
      '--html は、単体 HTML（oshiete build と同じ。顧客に、そのまま渡せる。intent などは、入っていない。mermaid は、使う定義だけ）。',
      '閲覧禁止（hidden）のアンケートも、管理者には書き出せる。出力先のファイルが、既にあるときは、--force がなければ、上書きしない。',
    ],
    options: [HTML_OPT, EXPORT_OUT_OPT, EXPORT_FORCE_OPT, URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: ['{"ok", "id", "out", "kind": "definition"|"html", "includesIntent", "questions", "bytes"}', FAIL],
    examples: [
      { note: '定義（intent つき）を、手元へ', cmd: ['oshiete host export hearing -o hearing.survey.json'] },
      { note: '単体 HTML を、手元へ', cmd: ['oshiete host export hearing --html -o hearing.html'] },
    ],
    see: 'export・build',
  },
  close: {
    synopsis: 'host close <id>',
    summary: '参照のみにする（公開停止）。回答者は、読むだけ',
    usage: 'host close <id> [--message <文>]',
    detail: [
      '回答者は、パスワードで入り、アンケートと自分の回答を、読み取り専用で見られる（書き出しも可）。回答・提出は、できなくなる。回答は残る。',
    ],
    options: [MESSAGE_OPT, URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: ['{"ok", "id", "status", "effectiveStatus", "state", "deadline"}', FAIL],
    examples: [{ note: '締め切る', cmd: ['oshiete host close hearing --message "ご協力、ありがとうございました"'] }],
    see: 'host open・host hide',
  },
  hide: {
    synopsis: 'host hide <id>',
    summary: '閲覧禁止にする（回答者は入れない。回答は残る）',
    usage: 'host hide <id>',
    detail: [
      '回答者からは、存在しないアンケートと同じ（404。パスワードの画面も出ない）。管理者は、集計・回答・CSV を、これまでどおり見られる。',
    ],
    options: [URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: ['{"ok", "id", "status", "effectiveStatus", "state", "deadline"}', FAIL],
    examples: [{ note: '隠す', cmd: ['oshiete host hide hearing'] }],
    see: 'host open',
  },
  open: {
    synopsis: 'host open <id>',
    summary: '公開に戻す（締め切りも変えられる）',
    usage: 'host open <id> [--deadline <ISO>|none]',
    detail: [
      '参照のみ・閲覧禁止から、公開中に戻す。--deadline で、締め切りを変える（none で、期限なし。省くと、変えない）。期限が過ぎたままだと、参照のみのまま。',
    ],
    options: [OPEN_DEADLINE_OPT, URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: ['{"ok", "id", "status", "effectiveStatus", "state", "deadline"}', FAIL],
    examples: [{ note: '再開して、期限をなくす', cmd: ['oshiete host open hearing --deadline none'] }],
  },
  password: {
    synopsis: 'host password <id>',
    summary: '回答者のパスワードを変える',
    usage: 'host password <id> [--password <文字> | --no-password]',
    detail: [
      'パスワードを変えると、以前のパスワードで入った回答者は、入り直しになる。どちらも省くと、ランダムに作って、この出力に 1 回だけ出す。',
    ],
    options: [PASSWORD_OPT, NO_PASSWORD_OPT, URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
    output: ['{"ok", "id", "noPassword", "password"?, "note"}', FAIL],
    examples: [{ note: '作り直す', cmd: ['oshiete host password hearing'] }],
  },
  destroy: {
    synopsis: 'host destroy',
    summary: 'デプロイしたホスト（Worker と D1）を消す（取り返しがつかない）',
    usage:
      'host destroy [--dir oshiete-host] (--backup <dir> | --no-backup) --confirm <Worker 名> [--keep-data] [--dry-run]',
    detail: [
      '取り返しがつかないので、次を満たさないと、何も実行しない：--confirm が wrangler.jsonc の name と一致する（--dry-run は、省ける）。--backup <dir> か --no-backup の、どちらかを付ける。',
      '--backup <dir>：デプロイ済みのホストから、全アンケートを <dir>/<id>/ に書き出してから消す（<rid>.md は host pull と同じ。definition.survey.json は host export の定義。table.csv）。1 つでも失敗したら、何も消さない。接続は、ほかの host コマンドと同じ（host.json・環境変数。basic か access）。',
      '消す順：npx --yes wrangler delete <name> --force → npx --yes wrangler d1 delete <D1 名> -y（--keep-data のときは、D1 は残す）。途中で失敗したら、そこで止まり、done・remaining に、済んだものと残りを出す。同じコマンドで、続きから消せる（すでに無いものは、済みとして飛ばす。wrangler のエラー文に頼る判断なので、warnings に出す）。',
      '成功すると、.oshiete/host.json の url（と、設定済みの目印）を消す。手元のファイル（oshiete-host/・管理者の一覧・バックアップ）は、消さない。Access・Durable Objects・シークレット・カスタムドメインの後片づけは、next に出す（手で行う）。',
    ],
    options: [
      DIR_OPT,
      BACKUP_OPT,
      NO_BACKUP_OPT,
      CONFIRM_OPT,
      KEEP_DATA_OPT,
      DRY_RUN_OPT,
      URL_OPT,
      USER_OPT,
      CONN_AUTH_OPT,
      ROOT_OPT,
    ],
    output: [
      '{"ok", "dryRun", "worker", "d1" | null, "backup": {dir, surveys: [{id, respondents}]} | null, "done": [], "remaining": [], "warnings": [], "next": [手で行うこと…]}   --dry-run は、"commands": [予定のコマンド] も付く（何も実行・接続しない）',
      FAIL,
    ],
    examples: [
      { note: '予定を見る', cmd: ['oshiete host destroy --backup backup/ --dry-run'] },
      { note: 'バックアップを取って、消す', cmd: ['oshiete host destroy --backup backup/ --confirm my-proj'] },
      { note: 'Worker だけ消す（D1 は残す）', cmd: ['oshiete host destroy --no-backup --keep-data --confirm my-proj'] },
    ],
    see: 'host pull・host export',
  },
  invite: INVITE_DOC,
  key: KEY_DOC,
};

const GROUP: CommandGroup = 'host';

/** `host <サブコマンド>` を、一覧に出す形にする */
export const HOST_COMMANDS = HOST_SUBS.map((sub) => ({
  name: `host ${sub}`,
  group: GROUP,
  ...HOST_DOCS[sub],
}));

export const HOST_ROOT_DOC: DocBody = {
  group: 'host',
  synopsis: 'host <サブコマンド>',
  summary: 'ホスト型：Cloudflare に 1 回デプロイして、大勢が、オンラインで答える',
  usage: `host <${HOST_SUBS.join('|')}> …`,
  detail: [
    'プロジェクトごとに、Cloudflare Workers（D1 に保存）を 1 回デプロイし、アンケートを足していく。回答者は、アンケートごとのパスワードで入り、匿名で答える。管理者は、/admin（Basic 認証、または Cloudflare Access）で、集計・回答・状態を見る。',
    '自分の Cloudflare アカウントに、デプロイしたときだけ、回答が、その Worker に送られる（第三者には、送らない）。wrangler は、同梱しない（npx --yes wrangler で呼ぶ）。',
    '接続先：.oshiete/host.json（{url, user, auth}。コミットされない）。basic：管理者のパスワードは、環境変数 OSHIETE_HOST_PASSWORD（保存しない）。access（Cloudflare Access）：Access のサービストークンを、環境変数 OSHIETE_HOST_ACCESS_CLIENT_ID・OSHIETE_HOST_ACCESS_CLIENT_SECRET に入れる（保存しない。user は、いらない）。--url・--user・--auth で上書きできる。',
    '',
    'サブコマンド（詳しくは oshiete host <サブコマンド> --help）:',
    ...HOST_SUBS.map((n) => `  ${HOST_DOCS[n].usage}  — ${HOST_DOCS[n].summary}`),
  ],
  options: [URL_OPT, USER_OPT, CONN_AUTH_OPT, ROOT_OPT],
  output: ['サブコマンドごとの JSON 1 つ。', FAIL],
  examples: [
    {
      note: '作る → デプロイ → 公開 → 回収',
      cmd: [
        'oshiete host init',
        'oshiete host deploy --admins-file admins.txt',
        'OSHIETE_HOST_PASSWORD=… oshiete host publish survey.json --share distribute',
        'OSHIETE_HOST_PASSWORD=… oshiete host pull <id> --out answers/ && oshiete collect answers/',
      ],
    },
  ],
  see: 'collect・check',
};

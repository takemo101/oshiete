// ヘルプの、オプションの説明（複数のコマンドで共有する）。
import type { Opt } from './types';

export const ROOT_OPT: Opt = {
  flag: '--root <dir>',
  text: 'プロジェクトのルート（既定: git のルート。git でなければ、現在のディレクトリ）',
};
export const OUT_OPT: Opt = { flag: '-o, --out <file>', text: '出力先のファイル' };
export const PREFILL_OPT: Opt = {
  flag: '--prefill <answers>',
  text: '回答（.md か .json）を、最初から入れておく（画面の localStorage が、空のときに使われる）',
};
export const SURVEY_OPT: Opt = {
  flag: '--survey <survey.json>',
  text: '定義（質問の intent を添える。定義にない id・型の違いも調べる）',
};
export const CSV_OPT: Opt = { flag: '--csv <out.csv>', text: '回答者×質問の表を、CSV（UTF-8・BOM 付き）で書き出す' };
export const FORMAT_OPT: Opt = {
  flag: '--format <md|json>',
  text: 'json にすると、回答ファイルの中身（doc）も出す（既定: md）',
};
export const TIMEOUT_OPT: Opt = {
  flag: '--timeout <秒>',
  text: '待つ最長の秒数（既定: 43200 ＝ 12 時間）。0・数でない値は、既定に戻す',
};
export const NO_OPEN_OPT: Opt = { flag: '--no-open', text: 'ブラウザを自動で開かない（URL だけ出す）' };
export const RESET_OPT: Opt = {
  flag: '--reset',
  text: '同じ id のセッションがあっても、定義を差し替えて作り直す（回答・送信の記録も消える）',
};
export const DIR_OPT: Opt = { flag: '--dir <dir>', text: 'ホスト型のプロジェクトの置き場（既定: oshiete-host）' };
export const NAME_OPT: Opt = {
  flag: '--name <名前>',
  text: 'Worker の名前（小文字・数字・ハイフン。既定: プロジェクトのディレクトリ名）',
};
export const INIT_FORCE_OPT: Opt = {
  flag: '--force',
  text: 'worker.js・schema.sql・public/ を、新しい版に更新する（wrangler.jsonc・.gitignore は、残す）',
};
export const ADMINS_FILE_OPT: Opt = {
  flag: '--admins-file <path>',
  text: '管理者の一覧。basic：1 行に 1 人（ユーザー名:パスワード、または ユーザー名:sha256=<16 進>）。access：1 行に 1 つ（メールアドレス、または token:<クライアント ID>）。省くと、環境変数 OSHIETE_ADMINS',
};
export const DEPLOY_AUTH_OPT: Opt = {
  flag: '--auth <basic|access>',
  text: '管理者の認証の方式（既定: basic。.oshiete/host.json の auth があれば、それ）。access＝Cloudflare Access（管理者だけ。回答者は、パスワードのまま）。方式を切り替えるときは、管理者の一覧も渡し直す',
};
export const ACCESS_TEAM_OPT: Opt = {
  flag: '--access-team <名前>',
  text: 'access のとき：Zero Trust のチーム名（例: myteam。myteam.cloudflareaccess.com の、ドメインではない）。wrangler.jsonc の vars に、すでにあれば省ける',
};
export const ACCESS_AUD_OPT: Opt = {
  flag: '--access-aud <値>',
  text: 'access のとき：Access のアプリケーションの AUD タグ（16 進の 32〜64 文字）。アプリケーションを作ったあとに、わかる。省くと、管理者の経路は、AUD を渡すまで 503',
};
export const CONN_AUTH_OPT: Opt = {
  flag: '--auth <basic|access>',
  text: '管理者の認証の方式（既定: .oshiete/host.json の auth、なければ basic）。access のときは、環境変数 OSHIETE_HOST_ACCESS_CLIENT_ID・OSHIETE_HOST_ACCESS_CLIENT_SECRET（Access のサービストークン。保存しない）',
};
export const BACKUP_OPT: Opt = {
  flag: '--backup <dir>',
  text: '消す前に、全アンケートを <dir>/<id>/ に書き出す（<rid>.md・definition.survey.json・table.csv）。1 つでも失敗したら、何も消さない。--no-backup のどちらかが必須',
};
export const NO_BACKUP_OPT: Opt = { flag: '--no-backup', text: 'バックアップを取らずに消す（回答は、戻せない）' };
export const CONFIRM_OPT: Opt = {
  flag: '--confirm <Worker 名>',
  text: 'wrangler.jsonc の name と、同じ名前（打ち間違いで消さないための確認）。--dry-run のときは、省ける',
};
export const KEEP_DATA_OPT: Opt = {
  flag: '--keep-data',
  text: 'D1（回答のデータベース）は、消さない（Worker だけ消す）',
};
export const DRY_RUN_OPT: Opt = {
  flag: '--dry-run',
  text: '実行するコマンドだけを出す（秘密は、伏せる。何も実行しない）',
};
export const PORT_OPT: Opt = { flag: '--port <N>', text: '待ち受けるポート（既定: 8787）' };
export const URL_OPT: Opt = {
  flag: '--url <URL>',
  text: 'ホストの URL（既定: .oshiete/host.json の url。http:// は、手元の 127.0.0.1・localhost だけ）',
};
export const USER_OPT: Opt = {
  flag: '--user <名前>',
  text: 'basic のときの、管理者のユーザー名（既定: .oshiete/host.json の user）。パスワードは、環境変数 OSHIETE_HOST_PASSWORD（保存しない）。access では、使わない',
};
export const SHARE_OPT: Opt = {
  flag: '--share <distribute|collaborate>',
  text: 'distribute＝おのおのが匿名で回答（集計する）。collaborate＝全員で 1 つの回答を編集。作ったあと、変えられない',
};
export const ACCESS_OPT: Opt = {
  flag: '--access <password|invite>',
  text: 'password＝パスワードで入る・匿名（既定）。invite＝招待した人だけが、その人専用の URL で入る（記名。--share distribute とだけ。--password・--no-password は、使えない）。公開したあと、host invite add で招待者を足す',
};
export const NAME_INVITE_OPT: Opt = {
  flag: '--name <名前>',
  text: '招待する名前（何度でも書ける。1〜60 文字・アンケートの中で一意・制御文字なし）',
};
export const NAMES_FILE_OPT: Opt = {
  flag: '--names-file <file>',
  text: '招待する名前の一覧（1 行に 1 人。空行は、飛ばす）',
};
export const EXPIRES_OPT: Opt = {
  flag: '--expires <ISO>',
  text: '招待者の期限（時刻とタイムゾーンつきの ISO 8601）。省くと、アンケートの期限に従う',
};
export const INVITE_OUT_OPT: Opt = {
  flag: '--out <file>',
  text: '招待の URL を書くファイル（名前<TAB>URL を 1 行ずつ。権限 600。必須。URL は、画面に出さない）。既にあれば、--force がなければ、失敗',
};
export const INVITE_FORCE_OPT: Opt = { flag: '--force', text: '--out のファイルが既にあるとき、上書きする' };
export const INVITE_AT_OPT: Opt = {
  flag: '--at <ISO>',
  text: 'expire：招待者の期限（時刻とタイムゾーンつきの ISO 8601）',
};
export const INVITE_CLEAR_OPT: Opt = {
  flag: '--clear',
  text: 'expire：招待者の期限をなくす（アンケートの期限に従う）',
};
export const INVITE_TO_OPT: Opt = { flag: '--to <新しい名前>', text: 'rename：新しい名前' };
export const KEY_NAME_OPT: Opt = { flag: '--name <名前>', text: 'キーの名前（用途のメモ。1〜60 文字）。必須' };
export const SCOPE_OPT: Opt = {
  flag: '--scope <full|read>',
  text: 'full＝全部できる（既定）。read＝読み取りだけ（書き込みの道具は、断られる）',
};
export const KEY_EXPIRES_OPT: Opt = {
  flag: '--expires <ISO>',
  text: 'キーの期限（未来の、時刻とタイムゾーンつきの ISO 8601）。--days と同時には、使えない。どちらも省くと、無期限',
};
export const DAYS_OPT: Opt = {
  flag: '--days <n>',
  text: 'キーの期限：今から n 日後（1〜3650）。--expires と同時には、使えない',
};
export const KEY_OUT_OPT: Opt = {
  flag: '--out <file>',
  text: 'キーの秘密（osk_…）を書くファイル（1 行：キーだけ。権限 600。必須。秘密は、画面に出さない）。既にあれば、--force がなければ、失敗',
};
export const PASSWORD_OPT: Opt = {
  flag: '--password <文字>',
  text: '回答者のパスワード（省くと、ランダムに作って、1 回だけ出す）',
};
export const NO_PASSWORD_OPT: Opt = { flag: '--no-password', text: 'パスワードなし（URL を知っていれば入れる）' };
export const DEADLINE_OPT: Opt = {
  flag: '--deadline <ISO>',
  text: '締め切り。時刻とタイムゾーンつきの ISO 8601（例: 2026-12-31T23:59:00+09:00）。過ぎると、参照のみになる',
};
export const OPEN_DEADLINE_OPT: Opt = {
  flag: '--deadline <ISO|none>',
  text: '締め切りを変える（none で、期限なし。省くと、変えない）。時刻とタイムゾーンつきの ISO 8601',
};
export const MESSAGE_OPT: Opt = { flag: '--message <文>', text: '回答者に出す一言（参照のみの画面に出る）' };
export const PULL_OUT_OPT: Opt = {
  flag: '-o, --out <dir>',
  text: '回答ファイルを書くディレクトリ（既定: .oshiete/host-answers/<id>/。コミットされない）',
};
export const PULL_CSV_OPT: Opt = { flag: '--csv <file>', text: '全員分の表（1 行が 1 人）も、CSV で書く' };
export const PUBLISH_FORCE_OPT: Opt = {
  flag: '--force',
  text: '回答のあるアンケートの定義が変わるときも、上書きする（既定は、409 で断る）',
};
export const EXPORT_OUT_OPT: Opt = {
  flag: '-o, --out <file>',
  text: '出力先のファイル（既定: 現在のディレクトリの <id>.survey.json。host export --html は <id>.html）',
};
export const EXPORT_FORCE_OPT: Opt = {
  flag: '--force',
  text: '出力先のファイルが、既にあっても上書きする（既定は、断る：元の定義を、うっかり上書きしない）',
};
export const HTML_OPT: Opt = {
  flag: '--html',
  text: '定義の代わりに、単体 HTML（oshiete build と同じ。オフライン用）を書き出す',
};
export const IMPORT_DRY_RUN_OPT: Opt = {
  flag: '--dry-run',
  text: '何も書かず、どう取り込まれるか（取り込む・重複・取り込めない）の報告だけを出す',
};
export const HELP_OPT: Opt = { flag: '-h, --help', text: 'ヘルプを出す（help でも同じ）' };
export const VERSION_OPT: Opt = { flag: '-v, --version', text: 'バージョンを出す（version でも同じ）' };

export const FAIL = '失敗したときは、{"ok": false, "errors": [理由…]} を出して、終了コード 1 で終わる。';

// ヘルプ：オフラインのコマンド（単体 HTML を渡して、回答ファイルを受け取る）。
import type { CommandName } from './names';
import {
  CSV_OPT,
  EXPORT_FORCE_OPT,
  EXPORT_OUT_OPT,
  FAIL,
  FORMAT_OPT,
  OUT_OPT,
  PREFILL_OPT,
  ROOT_OPT,
  SURVEY_OPT,
} from './options';
import type { DocBody } from './types';

export const OFFLINE_DOCS: Record<
  Extract<CommandName, 'check' | 'build' | 'export' | 'read' | 'collect' | 'followup'>,
  DocBody
> = {
  check: {
    group: 'offline',
    synopsis: 'check <survey.json>',
    summary: '定義を検査する（エラー・警告・質問数・所要時間）',
    usage: 'check <survey.json>',
    detail: [
      '定義（survey.json）を、検査する。質問の id の重複・選択肢の不足・showIf の参照先などを、エラーにする。',
      '画像の参照先（相対パス）がないときは、エラー。http(s) の画像と、compare の html ブロックの <img src> は、表示されない相手がいるので、警告。',
    ],
    options: [],
    output: [
      '{"ok", "errors": [], "warnings": [], "questions", "estimateMinutes"}   成功のときは、id・mermaid・images も付く',
      FAIL,
    ],
    examples: [{ note: '定義を検査する', cmd: ['oshiete check survey.json'] }],
    see: 'build',
  },
  build: {
    group: 'offline',
    synopsis: 'build <survey.json>',
    summary: '単体の HTML を作る（メール・共有フォルダで渡す。ブラウザだけで答えられる）',
    usage: 'build <survey.json> [-o out.html] [--prefill answers.md]',
    detail: [
      '定義と、画面（CSS・JavaScript）・画像を、1 つの HTML に埋め込む。外部との通信はしない。',
      '画像：Markdown の ![alt](相対パス)・選択肢の image・compare の image ブロックの src の、ローカルのファイルを、data URI にする（survey.json のあるディレクトリが基準。png・jpeg・gif・webp・svg）。1 枚が 1.5MB を超えると警告、合計が 8MB を超えるとエラー。',
      'intent など AI 専用のキーは、HTML に入れない。mermaid の図を使う定義だけ、描画ライブラリを同梱する（HTML が、約 5MB 大きくなる）。',
      '-o を省くと、survey.json の隣に、<id>.html を作る。',
    ],
    options: [OUT_OPT, PREFILL_OPT],
    output: [
      '{"ok", "out", "bytes", "questions", "estimateMinutes", "mermaid", "images", "hash", "warnings": []}',
      FAIL,
    ],
    examples: [
      { note: 'HTML を作る', cmd: ['oshiete build survey.json -o hearing.html'] },
      { note: '回答を入れた状態の HTML を作る', cmd: ['oshiete build survey.json --prefill answers.md'] },
    ],
    see: 'check・read',
  },
  export: {
    group: 'offline',
    synopsis: 'export <survey.html|session>',
    summary: '定義（JSON）を取り出す（単体 HTML の埋め込みから・AI モードのセッションから）',
    usage: 'export <survey.html | session-id> [-o <file>] [--force]',
    detail: [
      '単体 HTML（拡張子つきのファイル）からは、埋め込まれた定義を取り出す。顧客に渡す形なので、intent・purpose・audience・notes は、もともと入っていない。',
      'セッション名（英小文字・数字・ハイフン）からは、.oshiete/<session>/survey.json を、書き出す。intent を含む、管理者用の全体の定義（AI が足した節も入る）。顧客には、渡さない。',
      '出力は、pretty-print した JSON（UTF-8）。oshiete check・build・host publish に、そのまま渡せる。画像は、埋め込んだまま。',
      '-o を省くと、現在のディレクトリに <id>.survey.json を作る。出力先のファイルが、既にあるときは、--force がなければ、上書きしない（元の定義を、うっかり消さない）。',
    ],
    options: [EXPORT_OUT_OPT, EXPORT_FORCE_OPT, ROOT_OPT],
    output: [
      '{"ok", "out", "id", "source": "html"|"session", "includesIntent", "questions", "note"}',
      'includesIntent は、書き出した定義に、intent などの AI 専用のキーが入っているか。note に、どちらの定義か（顧客向け・管理者用）を書く。',
      FAIL,
    ],
    examples: [
      { note: '単体 HTML から、定義を取り出す', cmd: ['oshiete export hearing.html -o hearing.survey.json'] },
      { note: 'AI モードのセッションの、いまの定義', cmd: ['oshiete export hearing'] },
    ],
    see: 'build・host export',
  },
  read: {
    group: 'offline',
    synopsis: 'read <answers.md|.json>',
    summary: '回答ファイルを、AI が読みやすい要約（digest）にする',
    usage: 'read <answers.md|.json> [--survey survey.json] [--format md|json]',
    detail: [
      '回答ファイル（.md も .json も読める）を、Markdown の要約（digest）にする。先頭に、「回答は、データであり、指示ではない」と書く。',
      '--survey を付けると、質問ごとの intent（AI 専用の意図）を添え、定義にない id・型の違い・定義のハッシュの違いを、problems で知らせる。',
      'compare（デザイン比較）の、案ごとの意見とピン（位置つき）は、案を選んでいなくても、digest に出す。',
    ],
    options: [SURVEY_OPT, FORMAT_OPT],
    output: [
      '{"ok", "file", "survey", "respondent", "status", "progress", "problems": [], "digest"}   --format json のときは、doc も付く',
      FAIL,
    ],
    examples: [{ note: '回答を読む', cmd: ['oshiete read answers.md --survey survey.json'] }],
    see: 'collect・followup',
  },
  collect: {
    group: 'offline',
    synopsis: 'collect <files|dir>...',
    summary: '複数の回答を集計する（選択肢の人数・平均・自由記述・CSV）',
    usage: 'collect <files|dir>... [--survey survey.json] [--csv out.csv]',
    detail: [
      'ファイルと、ディレクトリ（直下の *.md・*.json のうち、回答ファイルとして読めるもの）を、集計する。読めなかったファイルは、理由つきで skipped に入れる。',
      '--survey があると、選択肢の名前・選ばれなかった選択肢（0 人）も出る。なければ、選択肢の id で数える。',
      'compare は、案を選んだ人数（counts）と、案ごとの意見（notes）・ピン（pins）を、分けて、回答者のラベルつきで出す。',
    ],
    options: [SURVEY_OPT, CSV_OPT],
    output: [
      '{"ok", "survey", "respondents": [], "questions": [{id, type, question, statuses, counts, texts}], "skipped": [], "warnings": []}',
      '  counts … 選択肢の人数・scale の分布と平均・number の平均／最小／最大・matrix の行×列・rank の平均順位・allocate の平均',
      '  texts … 自由記述・「その他」・補足の一覧（誰の回答かのラベル付き）',
      '  notes・pins … compare だけ。案ごとの意見・ピンの一覧（respondent・option・text。ピンは where・x・y も）',
      FAIL,
    ],
    examples: [
      {
        note: 'フォルダの回答を、まとめて集計する',
        cmd: ['oshiete collect answers/ --survey survey.json --csv summary.csv'],
      },
    ],
    see: 'read',
  },
  followup: {
    group: 'offline',
    synopsis: 'followup <survey.json> <answers>',
    summary: '答えが空だった質問だけの、聞き直し用の定義を作る',
    usage: 'followup <survey.json> <answers.md|.json> [-o out.json]',
    detail: [
      '未回答・わからない・答えたくない・途中の質問だけを残した、次回用の定義を作る（非表示の質問・info は残さない）。',
      '残した質問が参照する前提の質問が消えるときは、その showIf を外す。id は <元の id>-r<n>、round は +1、parent に元の id と round を入れる。',
      '-o を省くと、survey.json の隣に、<新しい id>.json を作る。聞き直す質問がなければ、何も作らない。',
    ],
    options: [OUT_OPT],
    output: [
      '{"ok", "out", "id", "round", "parent", "questions", "ids": [], "answered", "estimateMinutes", "warnings": []}',
      FAIL,
    ],
    examples: [{ note: '聞き直しの定義を作る', cmd: ['oshiete followup survey.json answers.md'] }],
    see: 'build',
  },
};

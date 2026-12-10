# 検証の記録

**追記専用**。過去の記録と見出しは、書き換えない。形式：対象・環境・操作・観測・残る制約。

## 試作（vanilla JS 版）の確認（2026-12-02）

環境：macOS・Google Chrome（Playwright の `channel: 'chrome'`）・Node 24.15.0。`.legacy/`（試作。TypeScript 版への移行後に削除済み）。

| 対象 | 操作 | 観測 |
|---|---|---|
| オフライン（`file://`） | 5 問のサンプルを開き、答え、リロード | 「続きから（n / 5 問）」で復元した |
| オフライン | 同じ HTML を別のパスにコピーして、同じ Chrome のコンテキストで開く | 回答が引き継がれた（Chrome は、ローカルファイルを同じ保存領域で扱うと見られる。[推測]） |
| 書き出し | メニュー「途中保存して書き出す」→ 回答ファイル（.md） | ダウンロードされた。CLI の `read`・`followup` が読めた。定義のハッシュが、画面（ブラウザ）と CLI で一致した（定義を直した後に作り直していない HTML では、`hash-mismatch` が出ることも確認） |
| AI モード | `open` → 答える → 「AI に送る」→ `poll` が回答を受け取る → `apply`（Mermaid つきの節を足す）→ 画面が自動で切替 → 2 周目 → `pull` → `close` | 通った。コンソールエラー 0 |
| 単体テスト | `npm test`（node:test） | 54 件通過（core・md・CLI・サーバー） |

残る制約：Safari・Firefox・Windows 未確認。メール添付をそのまま開いたときの保存の挙動は、未確認。`beforeunload` の確認ダイアログの実表示、クリップボードが使えない環境でのコピー、印刷 CSS は、未確認。実際の Claude Code が `/oshiete` を使って、`poll` の終了で再開することは、未確認（人間の確認待ち）。

## TypeScript 版

（移行後の確認は、ここから下に追記する）

### 2026-12-02：移行後の確認（TypeScript・React 版）

環境：macOS・Google Chrome（Playwright の `channel: 'chrome'`）・Node 24.15.0・pnpm 12.11.2。

| 対象 | 操作 | 観測 |
|---|---|---|
| 静的・自動 | `pnpm typecheck`・`pnpm lint`・`pnpm test` | エラー 0。vitest 26 ファイル・407 件が通過（shared・session・server・cli・web〔jsdom〕・architecture・後方互換の fixtures・配布物が古くないこと・版の一致） |
| e2e（`pnpm test:e2e`） | オフライン（`file://`）：通し・復元・書き出し・読み込み・mermaid・390px・ダーク・全種類・compare（選択・意見・ピン・拡大・書き出し・読み込み）。AI モード（モックサーバー）：途中送信・待機・SSE・メッセージ・別の案 | 36 件通過。コンソールエラー 0 |
| **実物の通し**（ビルドした `oshiete.js` と実サーバー・ビルドした画面） | `open` → 1 問だけ答えて、ヘッダの「AI に送る」（途中送信）→ `poll` が受け取る（`progress`・`newIds`）→ `apply`（`message` だけ）→ 画面上部にメッセージ → `apply`（`round` なしで質問を足す）→ 回答の途中のまま、移動せず、左の一覧に「新着」→ compare で「別の案を見たい」→ `pull`（`kind: "more"`・`prompt`）→ `apply`（`addOptions`）→ カードが増える → `close` | 通った。コンソールエラー 0。**この通しで、サーバーの `message.id`（数）を、画面が文字列として読んでいて、メッセージが黙って消える不具合を見つけた**（モックでは、文字列の id で、通っていた）。直して、サーバーのスキーマ（`StateResponseSchema`）と画面の parse の契約テスト（`app/test/web/session-contract.test.ts`）を足し、壊して落ちることを確かめた |
| 画面の見た目 | 広い画面で、質問の一覧（状態の記号・新着）・AI のメッセージ・compare（HTML のモック・画像・おすすめ）のスクリーンショットを目で確認。Markdown（表・Mermaid の図・画像・注意書き・選択肢の説明）の描画を確認 | 崩れなし（390px・ダークは、e2e の担当が確認） |

残る制約・未確認：Safari・Firefox・Windows。実際のタッチ操作（ピンのドラッグ・拡大のピンチ）。メール添付をそのまま開いたときの保存の挙動。実際の Claude Code が `/oshiete` を使って、`poll` の終了で再開すること（人間の確認待ち）。`beforeunload` の確認ダイアログの実表示。画面（`app.html`）のサイズは約 600KB（React を含む。試作は約 170KB。`zod` を画面から外すと約 95KB 減る見込み〔測定値。未適用〕）。

### 2026-12-02：UI の見直し・入力の形式チェック・CSV・サイドバー・拡大表示の後の確認

環境：macOS・Google Chrome（Playwright）・Node 24.15.0。

| 対象 | 操作 | 観測 |
|---|---|---|
| 静的・自動 | `pnpm typecheck`・`pnpm lint`・`pnpm test` | エラー 0。vitest 30 ファイル・478 件（形式チェック・CSV の option_notes/pins・配布物が古くないこと を含む） |
| e2e（`pnpm test:e2e`） | オフライン・AI モード（モック）・compare・形式チェック・進み具合・拡大ビューア・サイドバー | 55 件通過 |
| 実サーバー | ビルドした `oshiete.js` ＋実サーバー＋見直し後の画面：`open` → 途中送信 → `poll`（`progress`）→ `apply`（`message`＋`append`）→ 画面にメッセージ・追加の質問・新着 | 通った。コンソールエラー 0 |
| 見た目 | 見直し前後を、広い画面・ダーク・スマホ（390px）のスクリーンショットで見比べた（`docs/ui-design.md` の 10 項目）。横スクロールの有無（320・375・414・768・1360px）は数値で確認 | 方針どおり。文字のコントラスト 4.5:1 以上（34 組を実測） |
| 形式チェック | email/tel/url/number の誤り：「次へ」「完了」で止まり、入力欄の下に理由が出る。空欄・「わからない」は進める | 通った（vitest・e2e） |
| 進み具合 | 全問に普通に答えると、ヘッダが n / n になる（26 問で確認）。足りない質問は「途中」として数え、理由が質問の下と左の一覧に出る | 「22 / 25」は、数え間違いではなく、途中（配分の合計・順位・行の答え漏れなど）が数えられていなかったもの。ヘッダを「回答 n / m 問・途中 k 問」にした |
| CSV | 「表計算用（.csv）」に、compare の案ごとの意見（`option_notes`）とピン（`pins`）の列を足した（案を選ばなくても入る） | vitest で確認。**実際のブラウザでダウンロードした CSV を Excel で開く確認は、未実施** |

残る制約・未確認：Safari・Firefox・Windows。実際のタッチ操作（ピンのドラッグ・ピンチ・サイドバーの取っ手）。`warn`・`ok` の色の文字のコントラスト。全コントロールを Tab で巡る確認。`prefers-reduced-motion` の実際の挙動。メール添付をそのまま開いたときの保存。実際の Claude Code が `/oshiete` で動くこと。

### 2026-12-02：AI からのメッセージを、ベル＋モーダルにした

- AI からのメッセージは、画面の上に出さない。ヘッダのベル（未読の数つき）を押すと、モーダルで読める（履歴つき。未読は「新着」）。読むと既読になり、次の起動でも保存される（`oshiete:ui:v1`）。メニューの「AI からのメッセージ」からも開ける。
- 実サーバーのデモ（`/tmp/oshiete-demo`）で、ベルの数・モーダルを、実ブラウザで見た。vitest・e2e は通過。
- 見つけた不具合：見直し後、`dialog.dlg` が、画面の左上に出ていた（`margin: auto` が効いていなかった）。中央に直した（確認・書き出しなど、すべてのダイアログに効く）。

### 2026-12-02：コードの見直し（リファクタリング）の後の確認

方針は `docs/decisions.md` の「12. コードの見直し」。3 つの領域（shared・server/cli・web）を、レビュー → 修正の順で進めた。

| 対象 | 操作 | 観測 |
|---|---|---|
| 静的・自動 | `pnpm build` → `pnpm typecheck`・`pnpm lint`・`pnpm test` | エラー 0。vitest 35 ファイル・506 件（新規：意見・ピンの絞り込み、種類ごとの正規化、rounds、stop の ESRCH/EPERM、`opened:false`、ピンチ、architecture） |
| e2e | `pnpm test:e2e` | 55 件通過（ビルド後） |
| 実サーバー | ビルドした CLI＋実サーバー＋画面：open → 途中送信 → `poll` → `apply`（message＋append）→ ベルの未読 1 → モーダルにメッセージ | 通った。コンソールエラー 0 |
| 互換 | ゴールデン（`test/fixtures/`）は、1 バイトも変えていない。`compatibility.test.ts` が通る | 通った |

未確認：リファクタリング後の、ピンチ・ドラッグなど実際のタッチ操作（ピンチは純粋な計算だけ、単体テスト）。

### プラグイン対応・複数エージェント（2026-12-02）

**対象**：Claude Code・omp・pi・grok・agy・codex・opencode で、oshiete を入れて使えるようにしたこと（`.agents/plugins/marketplace.json`・`package.json` の `pi` と `pi-package`・SKILL.md の待ち方 3 種・`oshiete watch`）。手順は rikai の [プラグイン対応](https://github.com/takemo101/rikai/blob/main/docs/verification.md) に倣った。**環境**：macOS（Apple Silicon）。claude 2.1.333・omp 19.4.1・pi 1.7.0・grok 1.0.97・agy 1.5.21・codex 0.172.0・opencode 2.4.3。版は 0.3.0（`package.json`・`plugin.json`）。

**利用者の環境を変えない方法**：入れる操作は、すべて `HOME` を一時のディレクトリ（`/tmp/oshiete-home.XXXX`）に向けて実行し、**ローカルのパス（このリポジトリ）を指定した**（GitHub のリモートが、まだないため）。確認のあと、一時のディレクトリは消した。実行の前後で、`~/.claude`・`~/.codex`・`~/.grok`・`~/.gemini`・`~/.pi` に、oshiete に関するファイルが増えていないことを、`find -newer` で確かめた（`~/.omp` で新しかったのは、この作業をしていたエージェント自身のセッションの記録だけ）。

| エージェント | 実行したこと（一時の `HOME`・ローカルのパス） | 観測 |
|---|---|---|
| Claude Code | `claude plugin validate .`／`plugin marketplace add <パス>` → `plugin install oshiete@oshiete` → `plugin list`・`plugin details oshiete` | 検証は通過（警告は、版がないことだけ。意図どおり）。入って有効（`Version: unknown`：版は書かない）。スキル 1 つ（`oshiete`） |
| omp | `omp plugin marketplace add <パス>` → `plugin install oshiete@oshiete` → `plugin list`・`plugin doctor` | `oshiete@oshiete (0.3.0) (user)` が入った。`doctor` は、エラー 0（警告 1：`package_manifest` が、まだない） |
| pi | `pi install <パス>` → `pi list` | 入った（`User packages` に、リポジトリのパスが出た） |
| grok | `grok plugin validate .`／`plugin install <パス> --trust` → `plugin list`・`plugin details oshiete`・`grok inspect --json`（空の一時ディレクトリで） | 検証は通過（0.3.0・スキルのディレクトリ 1）。入った。`inspect` に、`source.plugin_name = oshiete` のスキル `oshiete`（`…/skills/oshiete/SKILL.md`）が出た |
| agy | `agy plugin validate .`／`plugin install <パス>` → `plugin list` | 通過（警告 1：リポジトリの `AGENTS.md` は、プラグインの規則として読まれない。意図どおり。logo がない注意）。入って有効（0.3.0・スキル 1） |
| codex | `codex plugin marketplace add <パス>` → `plugin list`（`not installed`）→ `plugin add oshiete@oshiete` → `plugin list` | `installed, enabled`（0.3.0）。コピー先は `~/.codex/plugins/cache/oshiete/oshiete/0.3.0`（一時の `HOME` の下）。`skills/oshiete/` が入った |
| opencode | （プラグインの仕組みがないため、入れる操作はない） | **何も実行していない**。`opencode --help`・`opencode debug --help` を見て、スキルを一覧する非モデルのコマンドがないことを確かめただけ |
| スキルのコピー | `CLAUDE_SKILLS_DIR=<一時> bash install.sh` | `<一時>/oshiete/` に、`SKILL.md`・`oshiete.js`・`public/`・`references/`・`examples/`・`THIRD-PARTY-LICENSES.txt` がコピーされた |
| 入れたコピーの実行 | codex・grok・agy の、入れたコピーの `skills/oshiete/oshiete.js --version` | 3 つとも動いた（`oshiete 0.2.0`：その時点の `skills/oshiete/oshiete.js` は、版を 0.3.0 に上げる前のビルドだったため。ビルドし直せば 0.3.0 になる） |

**気づいたこと**：ローカルのパスから入れると、claude・codex・grok・agy・omp とも、リポジトリを**丸ごと**（`app/`・`node_modules/` を含めて）一時の `HOME` にコピーした（1GB 前後ずつ。agy の `.gemini` は 3.6GB）。clone した直後のリポジトリ（`node_modules` なし）や GitHub からの導入では、この大きさにならない（[INFERENCE]：実行していない）。確認のあと、一時のディレクトリごと消した。

**`oshiete watch`（実際のプロセスでの確認）**：`--outdir /tmp/…` にビルドした CLI（版 0.3.0）と、一時のプロジェクトのセッション（`examples/sample.survey.json`）で、画面の代わりに `curl`（合言葉の Cookie・Origin つき）で送信し、`watch` の標準出力を、行ごとに時刻つきで読んだ。結果：送信のたびに 1 行（`event: feedback`）・同じ内容は 2 度出ない・未処理のまま送り直すと、同じ round がまた出る・`apply`（round 1）のあとの送信は round 2 として出る・`apply` の `close` で `event: closed` を出して、終了コード 0。標準エラーは、診断だけ。ないセッションは、`{"event":"error","ok":false,…}` の 1 行と終了コード 1。終了したセッションは、起動の直後に `closed` を出して終わる。**標準出力の読み手が閉じたとき（EPIPE）の終了は、実プロセスで確かめていない**（確かめようとしたが、次の書き込みが起きるまで気づけず、止まったままになった。この仕組みは rikai の `watch` と同じで、読み手が閉じたあとに、次の出力があった時点で終わる）。確認のあと、サーバー・一時のものは止めて、消した。

**自動テスト**：`app/test/cli/ai-mode.test.ts` に `watch` の 6 件（1 行 1 JSON・同じ内容は 2 度出ない・送り直しはまた出る・apply で次の往復が出る・close で終わる／すでに届いている送信は起動の直後に出す・apply しない／`kind: more`／`--timeout` で `timeout`／ないセッション・不正な名前・名前なしは `event: error` と終了コード 1／U+2028 などで行が割れない）、`app/test/plugin.test.ts` に、マニフェストの名前・版・`pi.skills`・codex のカタログの `source.path`・SKILL.md の frontmatter（`name` と `description` だけ・`name` がディレクトリ名と同じ）・`references/` の案内、を足した。**実装を壊して落ちることを確かめた**のは、`watch` の「同じ内容の印」を往復の番号だけにしたとき（送り直しのテストが落ちた）。プラグインのテストは、実装を壊しての確認を、していない。

**確認していない範囲**：

- **実際のエージェントでの `/oshiete` の通し**（Claude Code・omp・pi・grok・agy・codex・opencode の、すべて）。モデルを使う実行は、1 件もしていない（認証情報が、一時の `HOME` にないため。実際の `HOME` は、使わなかった）。スキルが、実際に読み込まれて、`oshiete status` などを実行できることは、**どのエージェントでも、確かめていない**（grok の `inspect` が、スキルを一覧したことだけが、読み込みに近い観測）。
- 呼び出しの名前（`/oshiete:oshiete`・`/skill:oshiete`・`/oshiete`・codex の表示）。README の表は、rikai の確認と、各エージェントのドキュメントによる。
- **GitHub を指定するコマンド**（`takemo101/oshiete`）：公開した後に確かめる（次の記録を見る）。
- **`oshiete watch` を、実際のエージェントの Monitor などで使うこと**。`poll` の、バックグラウンドでの再開（Claude Code の `run_in_background`・opencode の自動のバックグラウンド化）も、この記録では、確かめていない。「送りました」→ `pull` の流れを、実際のエージェントで動かしたことも、ない。
- opencode が `~/.claude/skills/` を読むこと・専用の場所を読むこと（この記録では、確かめていない）。
- pi・grok・agy のスキルの置き場（`~/.pi/agent/skills/`・`~/.grok/skills/`・`~/.gemini/config/skills/`）にコピーして、読み込まれること（rikai の README の記述を移した。実行していない）。
- 同じ名前のスキルが、複数の場所にあるときの扱い。更新（版を上げたときに、入れたものが更新されること）。
- Windows・Linux。

### 2026-12-02：AI が終えたあとの、読み取り専用の見返し

- 完了画面の「回答を見る」→ 読み取り専用の確認画面（「直す」・完了・送信なし）。左の一覧から行へ飛べる。ベルと書き出しも使える。読み込み直しても同じ。
- 実サーバーで `close` したデモのセッションを、実ブラウザ（Chrome）で開いて確認した（「直す」ボタン 0 個、コンソールエラー 0）。vitest・e2e（`live.spec.ts` の closed の流れ）を通過。全体：`pnpm test` 526 件・`pnpm test:e2e` 55 件。
- 未確認：Chrome 以外のブラウザ。実際の操作での使い心地。

### 2026-12-02：GitHub を指定するインストールコマンド（公開後）

`takemo101/oshiete`（public・`main` = `d9aa8c9`）を、README のコマンドのまま、一時の `HOME` で実行した（`~/.claude`・`~/.codex`・`~/.pi`・`~/.grok`・`~/.gemini` には書いていない。実行後に、存在しないことを確かめた）。

| エージェント | 実行したコマンド | 結果 |
|---|---|---|
| Claude Code | `claude plugin marketplace add takemo101/oshiete` → `claude plugin install oshiete@oshiete` → `list` | 入って有効（版は git のコミット `d9aa8c99acd5`） |
| omp | `omp plugin marketplace add takemo101/oshiete` → `omp plugin install oshiete@oshiete` → `list` | 入った（0.3.0） |
| pi | `pi install git:github.com/takemo101/oshiete` → `pi list` | 入った |
| grok | `grok plugin install takemo101/oshiete --trust` → `list` | 入った |
| codex | `codex plugin marketplace add takemo101/oshiete` → `codex plugin add oshiete@oshiete` → `list` | `installed, enabled`（0.3.0） |
| agy | `git clone` → `agy plugin install ./oshiete`（`list`） | 入って有効（0.3.0。スキル 1 つ） |

確認していない範囲：6 つのエージェントで `/oshiete` を実際に動かすこと（モデルを使う実行は、していない）。opencode（プラグインの仕組みがない。`~/.claude/skills/` に置く方法）。

### 2026-12-02：実エージェントでのスキル実行（オフラインモード）

作業ディレクトリは、エージェントごとの空の一時ディレクトリ。スキルは、インストールせずに読み込んだ（`--plugin-dir`・`--skill`・`.opencode/skills/`）。プロンプトは「クライアントに『今の業務の困りごと』を聞くアンケートを、オフライン用の単体 HTML に。質問は 4 問。`oshiete check` で検査して報告」。

| エージェント | 実行 | 結果 |
|---|---|---|
| Claude Code（既定のモデル。28 秒・$0.0064） | `claude -p "/oshiete:oshiete …" --plugin-dir <repo> --allowedTools "Bash(node:*)" "Read" "Write" "Edit"` | `survey.html`（約 640KB）を作成。`check`：4 問・エラー 0・警告 0。シェル関数の定義が安全チェックで断られ、`node` を直接呼んで同じ結果（SKILL.md に、この場合の書き方を足した）。最初の実行は、`Bash(node:*)` だけの許可で、書き込みが断られて失敗した（許可の設定が原因） |
| pi（91 秒） | `pi -p --skill <repo>/skills/oshiete "/skill:oshiete …"` | 作成。`check`：4 問・エラー 0・警告 0 |
| omp（12 秒） | `omp -p --plugin-dir <repo> "/skill:oshiete …"` | 作成。`check`：同じ |
| opencode（59 秒） | `.opencode/skills/oshiete/` に置いて `opencode run --auto "/oshiete …"` | skill と references を読み、`check` → `build`。作成。`check`：4 問・エラー 0・警告 0 |

4 つの `survey.json` の設問文を読んだ：すべて選択式中心の 4 問・全問に `intent`・「特に困っていない」の逃げ道あり。Claude Code と opencode が、特に具体的だった。omp は、自由記述が 2 問目で、頻度の選択肢に「なし」がなかった。

確認していない範囲：grok・agy・codex。**AI モード**（`open`・`poll`・`watch`・`apply`）の通し。各エージェント 1 回ずつの実行なので、毎回同じ出来になるか。

### 2026-12-02：GitButler・GitHub の流れ（使い捨て clone で確認）

使い捨ての clone（`/tmp`）で、`but` 0.23.2 を使った。実際のリポジトリに、PR #1〜#3（閉じた）が残る。ブランチは `main` だけ。

| 実行したこと | 観測 |
|---|---|
| `but setup` | 「もう不要」と表示。target は `origin/main` のまま |
| `but branch new` → `but commit -b` → `but pr new -F` | PR を作成。HEAD はその branch |
| `but absorb`・`but push` | PR の branch を書き換えて push できた。「review synchronization failed」の警告は出る |
| 並行 2 branch・`but apply`・`but unapply` | HEAD は `gitbutler/workspace`。最後の 1 つを外すと `main` に戻る。`-b` なしの commit は失敗 |
| 競合する branch の `but apply` | 断られる（exit 1） |
| `but pull` で競合・`but resolve apply <file>:1` | commit が `{conflicted}` になり、解けた |
| ローカルの bare remote で merge・squash・rebase を再現し、`but pull` | 3 通りとも統合済みと判定。branch は消え、`main` は進む |
| `git commit`（`gitbutler/workspace` 上） | commit はできるが、以後 `but` が失敗。`but teardown` で commit は取り消され、変更は残る |
| `git commit`（`main` 上） | `but` が `main` を 1 つの branch として扱い、次の branch がその上に積まれる |
| `but teardown --checkout-to main`・`but switch --workspace` | 通常の `main` と、workspace を行き来できた |
| 積んだ PR（`but branch new -A`＋`but pr new`） | PR を 2 つ作れた。`gh pr merge` は「非同期 merge API が必要」で失敗 |
| `gh pr close --delete-branch` | ローカルの git ref も消え、積み上げが壊れた（使わない） |

確認していない範囲：本物の `main` への merge（`gh pr merge --merge`）。`--ours`・`--theirs`・`but undo`・`but merge`。積んだ PR の非同期 merge API。`but absorb`＋`but push` のあとで、変更が未コミットに戻って見えた件の原因。

### 2026-12-02：画面（app.html）から zod 本体を外す

| 実行したこと | 観測 |
|---|---|
| 変更前をビルド（`build-web.ts --outdir /tmp/…`） | 639,259 B |
| 上限の定数を `shared/session/limits.ts` へ移し、shared を副作用なしにして再ビルド | 633,222 B（−6KB）。`protocol.ts` は外れたが、画面の zod（classic）が残る |
| 画面の 5 ファイルを `zod/mini` に移植（ツリーシェイクなし） | 641,783 B（効かない） |
| 両方を適用 | **569,461 B（−69,798 B）**。zod 本体と `protocol.ts` の文言は 0 件。CSS は同じ |
| 壊れた meta・state が既定値に落ちるテストを、変更前のコードにも当てた | 通る（挙動は変わらない） |
| `vitest`（web・shared・session・server・cli）・`playwright test`・`tsc`・`biome` | 509 件・55 件・エラーなし |

手書きのパーサーは、残りが約 20〜25KB の見積もりで、画面側の検査を二重に持つことになるので、採らなかった。shared に、import しただけで動く副作用を足すときは、`vite.config.ts` の `moduleSideEffects` の設定を見直す。

### 2026-12-02：他のエンジン・縮小モーション・キーボード・コントラスト・タッチ・CSV

| 実行したこと | 結果 |
|---|---|
| Playwright WebKit 27.2（本物の Safari ではない）で、`full-check.html`（`file://`）：回答・再読み込み・書き出し・compare・拡大ビューア | 再読み込み後も 5/5 件が復元。.md 12171・.json 7680・.csv 4291 バイト（CSV は先頭 `ef bb bf`）。コンソールのエラー 0。Chrome と同じ |
| Playwright Firefox 159 | **起動できない**（「Could not find profile folder」）。未確認 |
| `reducedMotion: reduce` で、ページ移動・メニュー・ダイアログ・トースト・ビューア・ドロワー | transform のアニメーション 0 件（fade のみ）。指定なしでは動く |
| `beforeunload`（`page.close({ runBeforeUnload: true })`） | 確認が出るのは、保存できず・AI に届かず・未書き出しで・回答があるときだけ。ほかの 4 通りでは出ない |
| Tab 巡回（導入・full-check の 22 問・確認・完了、ライト・ダーク。1215 停止） | すべて `:focus-visible` と 3:1 以上のリング。ダイアログ 5 種は、フォーカスを閉じ込め、Esc で閉じる。**直した不具合**：メニューの Esc・項目選択でフォーカスが `body` に落ちる／左の取っ手に枠がない |
| コントラスト（約 8650 個の文字・トークン 77 組、ライト・ダーク） | `ok/warn/danger-ink` は、ダークで 4.96:1 以上・ライトで 6.23:1 以上。**直した不具合**：ダークのベルの数字（2.85:1）・Mermaid の線上の文字（4.43:1）・`--line-strong`（2.99:1） |
| タッチ（`hasTouch`・CDP の touch イベント） | 取っ手のドラッグ 260→339→200px。Markdown の拡大ビューアのピンチ 140→274→156%。compare のビューアのピンチ 395→1000→844%。カードのピンのドラッグ・1 本指のパン |
| CSV を RFC 4180 の解析で読み戻す | BOM・CRLF・27 行 × 8 列。カンマ・引用符・改行を含む `option_notes`・`pins` が正しく戻る |
| CSV の数式（`=HYPERLINK(…)` など）：`shared/answers/csv.ts` を読んで発見 | `=`・`+`・`@`・タブ・CR・`-` で始まるセルは、表計算で実行されうる。**直した**：先頭に `'` を付ける（数 `-5`・電話番号 `+81 3-…` は、そのまま）。vitest で確認 |

確認していない範囲：Firefox、本物の Safari、実機のタッチ。Excel・Numbers で開いたときの見え方。`prefers-reduced-motion` のときのピンの `data-hot` は、CSS を読んだだけ。

### 2026-12-03：版を 0.1.1 にし、タグ・Release を消した

- `v0.3.1` の GitHub Release とタグを削除した（`gh release list` は 0 件・リモートのタグは 0 件）。タグ・Release は、今後も作らない（[開発手順](development.md#リリース)）。
- `package.json`・`plugin.json` の `version` を `0.1.1` にした（`app/test/plugin.test.ts` が食い違いを検出）。

### 2026-12-03：draw.io の図

- 対象：` ```drawio `（draw.io の XML を、ブラウザの中で SVG にする。`app/src/web/markdown/drawio/`）。SPEC F42。rikai の描画を移した。
- 環境：macOS・Chrome（Playwright の `channel: 'chrome'`）。
- 操作と結果：
  - 自動テスト：vitest で drawio の unit（モデル・経路・スタイル・文字・SVG・Markdown の中の描画）53 件、e2e（`app/e2e/drawio.spec.ts`）10 件が通った。内容は、スイムレーンとシーケンス図が SVG になり列の真ん中に出ること、「拡大表示」が窓の真ん中で開き、ホイール・ダブルクリック・Esc で操作できること、ライトとダークで文字 4.5:1・線 3:1 以上、外観を切り替えると色が描き直されること、圧縮された `<mxfile>` と複数ページ、壊れた XML と 500KB 超が理由とソースの文字で出ること、悪意のある XML（script・onerror・`javascript:`・外部の画像・スタイルの注入）が動かず通信もないこと、compare の `markdown` ブロックの図。全体：tsc・biome エラーなし、vitest 581 件、Playwright 65 件。
  - 実際の Chrome で、手作りの XML 3 種（業務フローのスイムレーン・シーケンス図・分岐のフローチャート）を、ライト・ダーク・拡大表示で見た。直した不具合は 3 つ：`umlFrame` が中身を隠す（`frame` 図形を追加）、活性化の帯につながる線が斜め（水平につなぐ）、ダークで線のラベルの地の色が図形と違う（標準の地の色をそろえた）。
  - ビルド後、`showcase` の drawio の質問を、実際のブラウザで開いて確かめた（スイムレーン・分岐・拡大ボタン。コンソールのエラー 0）。
  - `app.html`：570,029 → 611,703 バイト（+41.7KB）。描画の本体は動的 import で、図のない定義では動かない。
- 残る制約：XML は、**実際の draw.io アプリが書き出したものではなく**、書き出しに似せて手で書いた。本物の書き出しでの見え方（線の経路は、他の図形を避けない簡易ルーティング）は未確認。BPMN・AWS などの図形は四角で描く。インラインの Markdown（質問文・選択肢の説明）には、図は書けない。Safari・Firefox・実機のタッチは未確認。

### 2026-12-06：ホスト型（フェーズ 1：配布・管理画面・集計・CLI）

対象：`app/src/shared/host/`・`app/src/host/`（Hono・D1 アダプタ・Workers 入口）・`app/src/server/host-dev.ts`・`app/src/host-admin/`・`oshiete host`・画面の host モード。環境：macOS・Node 24.15・wrangler 4.171.0（`dev --local`）・Chrome（Playwright）。

| 対象 | 操作 | 観測 |
|---|---|---|
| 自動 | `pnpm typecheck`・`pnpm lint`・`pnpm test`・`pnpm test:e2e` | エラーなし。vitest 54 ファイル・771 件。e2e 78 件（`host.spec.ts` を含む） |
| 保存の契約 | `HostRepository` の同じ契約テストを、メモリ・ファイル・D1（`node:sqlite` に `schema.sql` を流す）に流した | 通った |
| セキュリティ（テスト） | Basic の 401・429／回答者のクッキーで管理者の経路に入れない／パスワード誤りの 401→429／クッキーの改ざん・別アンケート・古い版・30 日超過／CSRF ヘッダー・Origin（SameSite=Lax でも、他サイトからの書き込みは 403）／`intent`・`purpose` が、どの応答にも出ない／閲覧禁止は存在しないアンケートと同じ 404／タイトルのエスケープ／パスワードは作った直後の 1 回だけ／定義変更は 409（`force` で通る）／CSV の数式の無害化 | 通った。実装を 5 か所壊して（CSRF ヘッダー・Origin・パスワードの版・アンケートの識別・閲覧禁止）、それぞれテストが落ちることを確認 |
| Worker の実機（ローカル） | ビルドした `worker.js`（559KB・`node:*` なし）を、`wrangler dev --local`（ローカルの D1・静的アセット）で動かし、公開→入力画面→入る→保存→提出→一覧→集計→CSV→参照のみ→閲覧禁止（404）→再開→誤り 6 回（429）→削除 | 通った。`schema.sql` は 2 回流しても通る。実 Chrome で mermaid の描画・CSP 違反なし |
| 通し（Node） | ビルドした CLI の `oshiete host dev` ＋ CLI の `publish` ＋ 実 Chrome の 2 人の回答者（パスワード画面→誤り→入る→回答）＋管理画面（Basic）＋ `status`・`pull`（回答ファイル 2 つ・CSV）・`hide`（回答者の API が 404）・`close`（参照のみの画面） | 通った。コンソールのエラーは、誤りのパスワードの 401 だけ |
| 管理画面 | jsdom の vitest 37 件。実 Chrome で、1280px・390px・ライト・ダークを目視 | 一覧・状態の切り替え・パスワード（1 回だけ）・集計・回答一覧・公開（409→force）。横スクロールなし。HTML を含む題・回答は、文字のまま |
| CLI | 偽の管理者 API・偽の wrangler で、41 件 | `init`（足場・上書きの拒否）・`deploy`（コマンドの順序・シークレットを標準入力で渡す・`--dry-run` の伏せ字）・`publish`・`pull`・`close`/`hide`/`open`/`password`。パスワードは、引数・出力・`host.json` に出ない |
| 画面（host モード） | モックサーバーで e2e | 「AI に送る」・ベル・待機画面が出ない。自動保存・提出→完了→直す→再提出。参照のみ・期限切れ・共同回答の案内 |

見つけて直した不具合：`Referrer-Policy: no-referrer` だと、Chrome がフォームの POST に `Origin: null` を付け、パスワード画面から入れなくなる（`same-origin` にした）。クッキーの `SameSite=Strict` だと、メール・Slack のリンクから開くたびにパスワード画面になる（`Lax` にした。書き込みは、ヘッダーと Origin の検査で守る）。

確認していない範囲：**実際の Cloudflare へのデプロイ**（`wrangler d1 create` の出力の読み取り・非対話の `secret put`・デプロイ後の URL の読み取り・本番での PBKDF2 100,000 回の CPU 時間）。Windows。Safari・Firefox・実機のタッチ。共同回答（フェーズ 2）は、未実装。

### 2026-12-06：管理画面（/admin）の作り直し（0.2.1）

- 対象：`app/src/host-admin/`。方針は、本体の画面と同じ言語（紙・墨・藍）。一覧をカード（題・状態の札・提出率の細い棒・主操作は「集計を見る」、残りは「…」メニュー・URL のコピーとトースト）に、詳細に数字のタイル 4 枚（回答者・提出・途中・提出率）とタブ（集計／回答一覧／設定）、集計を多い順の横棒・分布のミニ・ヒストグラム・引用つきの自由記述に、公開を 4 手順に、状態の切り替えを 3 択（1 行の説明つき）にした。空・読み込み・失敗の表示を整えた。
- ロジック・API・型は、変えていない（パスワードを 1 回だけ出す・409→force・ID を打って削除は、そのまま。安全のテスト 9 件を保持）。
- 確認：`test/host-admin` 46 件を含め、vitest 780 件・e2e 78 件が通過。実 Chrome（デスクトップ・スマホ、ライト・ダーク）で、作り直し前後を見比べた（2 周）。文字のコントラストは、ライト 5.79:1 以上・ダーク 6.20:1 以上（実測）。ローカルのホストで、5 人の回答を作って、一覧・集計の表示を確認した。
- 未確認：実際の Worker・Basic 認証越しの表示。スクリーンリーダーの読み上げ。メニューのタッチ操作。

### 2026-12-06：共同回答（フェーズ 2）

対象：`share:"collaborate"`（1 つの回答を、全員で同時に編集）。サーバー（`app/src/shared/host/room*.ts`・`app/src/host/room-*.ts`・Durable Object）と、画面（`app/src/web/features/session/room-*.ts`）。**この節が、上の「共同回答の案内」「共同回答（フェーズ 2）は、未実装」の記述に代わる**（0.3.0 で実装した）。

| 対象 | 操作 | 観測 |
|---|---|---|
| 自動 | `pnpm typecheck`・`pnpm lint`・`pnpm test`・`pnpm test:e2e` | エラーなし。vitest 60 ファイル・866 件。e2e 87 件（`collab.spec.ts` 10 件を含む） |
| 部屋の規則 | インメモリと Durable Object の経路の、同じ 49 件（後勝ち・rev の単調増加・質問ごとの個別の却下・429・409・404・401・403・`Last-Event-ID` の再開・`: ping`・`closed` でストリームを閉じる・参加者の期限切れ・管理画面の `rid:"room"` と contributors・集計・CSV） | 通った。規則を 2 か所壊して（レート制限・後勝ち）、テストが落ちることを確認 |
| 本物の Worker | ビルドした `worker.js` を `wrangler dev --local`（ローカルの D1・Durable Object）で動かし、3 つのクッキーと SSE 1 本で通した | 通った。wrangler を止めて再起動しても、部屋（回答・提出）が残る |
| ブラウザ（Node 版） | ビルドした `oshiete host dev` ＋ 実 Chrome の 2 つのコンテキスト（田中・佐藤）：パスワード→名前→「いま 2 人」→一方が選ぶとすぐ他方に出る | 通った。コンソールのエラー 0 |
| ブラウザ（本物の Worker） | `wrangler dev --local` ＋ 実 Chrome の 2 つのコンテキスト：Q1・Q2 の即時の反映・「◯◯さんが編集中」・同じ質問の同時編集（「更新しました［反映する］」・後勝ち）・提出の通知・管理者の close（両方が読み取り専用）・再起動後の再読み込み | 通った。コンソールのエラー・CSP 違反・wrangler のログのエラーは 0 |
| CLI | `host deploy`・`host init --force` が、`wrangler.jsonc` に `ROOM`（Durable Object）と移行を、足りなければ冪等に足す（`--dry-run` は書かない）。`publish` の古い警告を消した | `vitest run test/cli` 96 件 |

見つけて直した不具合：共同回答の導入画面が、回答 0 件でも「途中まで答えています」「続きから」と出ていた（サーバーの `startedAt` を、答え始めた印と取り違えていた）。

確認していない範囲：**実際の Cloudflare へのデプロイ**・Durable Objects の本番での上限と課金。Safari・Firefox・実機のタッチ。管理画面からの部屋のリセット（`DELETE …/responses/room` は、`response-not-found`）は、未実装。

### 2026-12-06：定義の書き出し（0.3.1）

対象：画面の `⋯` メニュー「アンケートの定義（.json）を書き出す」（全モード）・`oshiete export`・`oshiete host export`・管理 API（`/definition`・`/html`）・管理画面の「書き出し」。

| 対象 | 操作 | 観測 |
|---|---|---|
| 自動 | `pnpm typecheck`・`pnpm lint`・`pnpm test`・`pnpm test:e2e` | エラーなし。vitest 63 ファイル・896 件、e2e 89 件 |
| 画面のメニュー | オフライン HTML で、メニューから書き出し（実 Chrome） | `<id>.survey.json`。`intent` を含まない（回答者向け）。AI が足した節（`round:2`）も入る。終了後・参照のみでも出る |
| 管理画面 | 実 Chrome（Basic 認証）で、「設定」タブの 2 つのダウンロード | `sample-hearing.survey.json`（`intent` つき）と `sample-hearing.html`（`intent` を含まない）が落ちる。認証なしは 401 |
| 単体 HTML | ホストの `/html` と `oshiete build` の出力を比べる（`showcase`・6,389,103 字） | `built` 以外が同一。ダウンロードした HTML を `file://` で開き、答えて `.md` を書き出せた。Mermaid の図も描かれる。コンソールのエラー 0 |
| CLI | `host export`（定義・`--html`）→ `export <html>` → `check` | 通った。既存ファイルへは `--force` なしで断る |

確認していない範囲：実際の Cloudflare Workers で、`ASSETS` から `mermaid.min.js` を取る経路（Node のファイル配信でだけ確認）。

### 2026-12-07：管理者の認証 `OSHIETE_AUTH=access`・管理画面の幅の体系（0.4.0）

| 対象 | 操作 | 観測 |
|---|---|---|
| 自動 | `pnpm typecheck`・`pnpm lint`・`pnpm test`・`pnpm test:e2e` | エラーなし。vitest 69 ファイル・991 件、e2e 89 件 |
| Access の検証（Worker） | WebCrypto で作った RSA 鍵で、本物の署名の JWT を作って検証 | 有効な人・サービストークンを受け入れる。`alg:none`・HS256・別の鍵・書き換え・`iss`／`aud` 違い・期限切れ・未開始・未知の `kid`・偽のヘッダーを断る（実装の `alg`・`iss` の検査を外すと、対応するテストが落ちる）。名簿にない人は 403。設定の誤りは 503。JWKS の取り直しは、1 分に 1 回まで |
| 範囲 | 回答者の経路 | Access の影響を受けない（パスワードのまま）。Basic の動きは変わらない |
| ブラウザ | `host dev`（access）＋ 署名した JWT を Cookie に入れた実 Chrome | `/admin` のヘッダーにメールと「Access」の印。一覧・集計が読める。認証なしは 401 |
| CLI | 偽の fetch・偽の wrangler（149 件） | `deploy`（両方式。`vars` の冪等・秘密は標準入力・`--dry-run`）・管理者の一覧の形の検査・サービストークンのヘッダー（Basic は送らない）・`host.json` の後方互換 |
| 管理画面の幅 | 幅 360・390・600・768・1024・1280・1536px の全 6 画面（42 通り）で、ヘッダーと本文の左右の端を計測 | 不一致 0。幅の変数（`--admin-max` など）とブレークポイント（640・960）を 1 つの体系にした。公開の画面で、右端が揃うことを実 Chrome で確認 |

確認していない範囲：**実際の Cloudflare Access（Zero Trust）**・実際の JWKS・ダッシュボードの手順の文言。`wrangler dev`。実機のタッチ。

### 2026-12-07：`but` だけの流れ（エージェントのセッション）

`commit` ヘルパー・raw の `git commit`・`git push` を使わず、`but` だけで、実際のリポジトリで通した（PR #16）。

| 操作 | 観測 |
|---|---|
| `but branch new docs/but-flow`（`main` の clean な状態から） | HEAD が、その branch になった |
| 2 つのファイルを編集 → `but status --json` の `uncommittedChanges[].cliId` を、まとめて `but commit -b docs/but-flow -m … <ID> <ID>` | 1 つのコミットになった |
| `but pr new docs/but-flow -F <file>` | branch を push して、PR #16 を作った |
| `gh pr merge 16 --merge`（`--delete-branch` なし）→ `gh api -X DELETE …/refs/heads/docs/but-flow` → `but pull` | merge できた。`but pull` が「docs/but-flow - integrated」。HEAD は `main`（merge 後の `860affd`）に戻り、`but status` は clean |

確認していない範囲：複数 branch の並行・積んだ PR・衝突（使い捨ての clone では、確認した）。`but` の更新（0.23.2 → 0.23.5 の案内が出ている。更新は、していない）。

### 2026-12-07：外観の切り替え・`host destroy`・justfile（0.5.0）

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` | 型・lint とも問題なし。vitest 1036 件が通った（新規：外観 27 件・`host destroy` 17 件ほか） |
| `pnpm test:e2e`（実 Chrome） | 95 件が通った（新規：`e2e/theme.spec.ts` 6 件） |
| 外観：OS=ライトで「ダーク」を選ぶ → 暗くなる → 再読み込みしても保つ。OS=ダークで「ライト」→ 明るくなる。「自動」→ OS に従う | e2e で確認（アンケート画面・管理画面） |
| 外観：Mermaid の図が、切り替えで描き直される | e2e で確認 |
| 外観：自動（OS ライト／ダーク）・ライト・ダークの 4 状態の目視（管理画面・アンケート・パスワード画面） | 実 Chrome で目視。コントラストの崩れなし |
| `host destroy`：確認の不一致・バックアップの指定なし・順序・`--keep-data`・`--dry-run`・再実行・秘密を出さない | 偽の wrangler と偽の管理者 API で、17 件が通った |
| `just host-destroy-dry` | `--dry-run` の出力（予定のコマンドと対象）を確認した |

確認していない範囲：実際の Cloudflare での `host destroy`（wrangler のフラグの実在だけ確認。「すでに無い」の見分けは、wrangler のエラー文に頼る）。AI モードのローカルサーバー（`server/`）の簡素なページには、`/theme.js` がない。Safari・Firefox での外観の切り替え。

### 2026-12-07：外観の切り替えを、ヘッダーのアイコンボタンにした（0.5.1）

「⋯」メニューの 3 択をやめ、rikai と同じ、押すたびに自動 → ライト → ダークと巡るアイコンボタン（モニター・太陽・月）にした。アンケート画面と管理画面の、ヘッダーに置く。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` | 問題なし。vitest 1039 件が通った |
| `pnpm test:e2e`（実 Chrome） | 97 件が通った（新規の `e2e/theme.spec.ts` は 8 件：巡る順・保存・再読み込みで保つ・OS=ダークの自動で「いまはダーク」・390px でヘッダーに収まる） |
| 実 Chrome の目視：アンケートと管理画面の、1100px と 390px、自動・ライト・ダークのヘッダー | 崩れなし |

メモ：e2e の初回の 1 回だけ、失敗の終了コードになった（原因は、特定できていない）。同じコードで、続けて 3 回、97 件すべてが通った。再び出たら、調べる。確認していない範囲は、前回と同じ（Safari・Firefox、AI モードのローカルサーバーの簡素なページ）。

### 2026-12-07：招待モード（0.6.0）

名前ごとに専用の URL を発行し、その URL を開いた本人だけが、記名で回答できる。招待者の一覧は、管理画面と CLI で管理する。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` | 問題なし。vitest 1197 件が通った（招待の単体・API は約 130 件。状態の導出 15 行・期限 3×3×公開状態 3 の 27 行の表、クッキーの改ざん・流用、token がログ・応答に出ないこと） |
| `pnpm test:e2e`（実 Chrome） | 通った（招待の回答者画面・管理画面の 390px のヘッダーほか） |
| `host dev`（実 HTTP）と実 Chrome：公開（`--access invite`）→ 3 人を追加（URL は `--out` のファイルにだけ・権限 600）→ URL を開く | `303` で `/s/<id>` に移り、アドレスに token が残らない。導入画面に「◯◯さんとして回答しています…」が出る |
| 回答 → 途中で閉じる → 同じ URL で開く | 「続きから（1 / 8 問）」で、同じ人として戻る。提出後は、「回答を直す」から再提出できる旨が出る |
| 再発行／取り消し／招待者の期限切れ | 旧 URL は 404／取り消しは 403 の専用ページ／期限切れは参照のみ（`303`）。管理画面の一覧に、状態のチップ（提出済み・期限切れ・取り消し・未開封）が出る |
| リンクなしで `/s/<id>`／でたらめな token | 中立の案内ページ（200）／404（「このリンクは使えません」） |
| `pull`・CSV | CSV の `名前` 列、`<rid>.md` の先頭の `名前: …`。出力に URL・token は出ない |
| 管理画面：1 回だけの URL の一覧（コピー・すべてコピー・ファイルとして保存・「二度と表示されません」） | 実 Chrome で目視。公開の手順 2 の「招待」、一覧・招待タブの 1180px・390px も目視 |
| `wrangler dev --local`（ローカルの D1）：公開→追加→URL→回答→再発行→取り消し→削除、同名の並行追加 6 回 | 通った（201 が 1 回、409 が 5 回） |

確認していない範囲：実際の Cloudflare・D1 の `UNIQUE` 制約の挙動、Access モードとの組み合わせ、Safari・Firefox、招待者が 1000 人のときの重さ、「ファイルとして保存」の実際のダウンロード。

### 2026-12-07：MCP サーバー（`/mcp`）と API キー（0.7.0）

Worker 自身が MCP サーバーになる（Streamable HTTP・ステートレス・JSON）。認証は、API キー（`Authorization: Bearer osk_…`）。キーは、複数・期限つき（無期限もある）で作れて、削除すると使えなくなる。方式は、試作で決めた（自前の JSON-RPC：SDK＋`@hono/mcp` は +300KB 超・ajv の `new Function` が Workers で禁止、公式 v2 は +300KB 超と `zod/mini` の警告。`worker.js` の増加は約 70KB）。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e` | 問題なし。vitest 1277 件・e2e 101 件が通った（MCP・キーの新規は約 100 件。期限切れ・回数制限・権限・招待 URL の混入・回答ありの差し替え・削除の確認の 6 か所を壊して、それぞれ落ちることを確認） |
| 試作（`/tmp`）：3 方式を、`wrangler dev --local` で実動作 | 3 方式とも動いた。SDK クライアント（v1・v2）・curl・実 Claude Code で接続 |
| `host dev` と curl：認証なし／GET／`initialize`／`tools/list`／`tools/call` | 401／405／版 `2025-06-18` と `serverInfo` を返す／19 ツール／アンケートの一覧を得た |
| `read` のキーでの書き込み／`delete_survey` の確認の不一致 | 「この API キーは、読み取り専用です」／「何も削除していません」（どちらも `isError`） |
| キーを削除した後／キーで `/api/admin/*` | どちらも 401 |
| **実 Claude Code**（`claude mcp add --transport http`）で `oshiete_list_surveys` を呼ぶ | 一覧（id と状態）を答えた。接続設定は、終わった後に消した |
| 管理画面の「API キー」：作成 → 1 回だけの秘密・接続の例（Claude Code・Cursor・Codex）→ 一覧（全部／読み取りのみ・期限・最終使用）→ 削除 | 実 Chrome で目視 |
| CLI `host key add --out`（権限 600・画面に秘密を出さない）／`list`／`delete` | 実サーバーで確認 |

確認していない範囲：実際の Cloudflare・D1、Access を使うときの `/mcp` のバイパス、Claude Code 以外のクライアント（Cursor・Codex の設定の書式は、管理画面が出す例のままで、実機では未確認。ChatGPT・Claude Desktop も未確認）、`wrangler dev --local` 以外での回数制限の挙動、ツール 19 個のうち、実クライアントから呼んだのは 1 つ（ほかは、`curl` と単体テスト）。

### 2026-12-07：MCP の接続の例を、推奨の 7 エージェントにした（0.7.1）

管理画面の「API キー」と `docs/mcp.md` の接続の例を、Cursor・Claude Code・Codex の 3 つから、推奨の 7 エージェント（oh-my-pi・Claude Code・pi・agy・Codex・opencode・grok）に替えた。各エージェントの追加の方法は、手元の CLI（`--help`・実際のコマンド）と公式の文書で調べた（出典は `docs/mcp.md`）。利用者の設定（`~` 以下）は、変えていない（一時ディレクトリで確認）。

| エージェント | 実機で確認したこと | 未確認 |
|---|---|---|
| pi 1.8.0 | `pi mcp add`・`list` で、`oshiete: connected, 19 tools`。環境変数が未設定だと失敗 | モデルを動かしたツールの呼び出し |
| grok 1.0.104 | `grok mcp doctor`（handshake OK・19 tools）・`list-tools`。`${VAR}` と `bearer_token_env_var` の展開 | ツールの呼び出し |
| Claude Code 2.1.337 | `mcp add --header`（`${VAR}` つき）・`mcp list` が `Connected`。前に、`oshiete_list_surveys` の呼び出しも確認 | project スコープの承認 |
| oh-my-pi 19.4.8 | `o2ctl mcp mount` で `connected: 19 tools` | `mcp.json` の `${VAR}`・`!command` の展開（文書のみ） |
| agy 1.5.25 | `agy mcp add`・`list`（設定の書き込みと表示） | MCP への接続・ツール一覧（ログインが要る）。`${VAR}` は展開されない報告あり |
| Codex 0.174.0 | `codex mcp add`・`list`・`get`（`streamable_http`・`Bearer token`） | 接続・ツール一覧 |
| opencode 2.4.5 | `opencode mcp add` が、v2 の書式（`mcp.servers.<名前>`）で書く | `opencode mcp list` が「No MCP servers configured」となり、読み込みを確かめられなかった。接続・ツール一覧 |

`pnpm build` → `typecheck` → `lint` → `test`（vitest 1283 件）→ `test:e2e`（101 件）は通った。管理画面の接続の例（7 つの選択・agy のキー入りの例・390px）は、実 Chrome で目視した。

### 2026-12-07：「1 回だけ表示する秘密」を、モーダルのダイアログにした（0.7.2）

API キーの作成直後と、招待 URL の追加・再発行の直後の表示を、ページの途中に出るカードから、ネイティブの `<dialog>`（`showModal()`）のモーダルにした。固定のヘッダー・スクロールする本文・固定のフッター。幅は最大 720px、高さは最大 90vh、640px 未満はほぼ全画面。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e` | 問題なし。vitest 1292 件・e2e 101 件が通った（モーダルの新規 9 件：開く・確認・戻る・Esc と背景・コピー済み・フォーカスの戻り・DOM に秘密が残らないこと） |
| 実 Chrome（1280px・390px）：作成 → モーダル → [閉じる]／Esc → フッターの確認（「戻る」にフォーカス）→「閉じる（二度と表示されません）」 | 確認に切り替わる。閉じると、`dialog[open]` がなくなり、ページに 43 文字の秘密が残らない（一覧の `prefix` だけ） |
| 招待 URL のモーダル（追加の直後） | 名前と URL の一覧・「すべてコピー」・「ファイルとして保存」・フッターの [閉じる]。実 Chrome で目視 |

確認していない範囲：Safari・Firefox での `<dialog>` の挙動、画面読み上げでの読み上げ、実際のダウンロード。

### 2026-12-08：確認・作成・追加・編集を、すべて同じモーダルにそろえた（0.7.3）

管理画面の「その場で 1 つの作業を完結させるもの」を、1 つの土台（`parts/modal.ts`：sm 480px／md 560px／lg 720px）のモーダルにそろえた。

| 種類 | 対象 |
|---|---|
| 確認（初期のフォーカスは「やめる」。アンケートの削除は ID の入力欄） | API キーの削除・招待者の取り消し／削除・アンケートの削除（一覧と設定）・回答の削除（一覧と詳細） |
| フォーム（初期のフォーカスは最初の入力欄） | API キーを作る・招待者を追加・招待者の期限を変える・名前を直す（作成・追加の後は、同じダイアログの中身が、秘密の表示に切り替わる） |
| 1 回だけ表示する秘密 | API キー・招待 URL・アンケートのパスワード（コピー済みなら、確認なしで閉じる） |

変えなかったもの：設定タブの常設のフォーム、メニュー、トースト、公開ページ本体、エージェントの選択。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e` | 問題なし。vitest 1297 件・e2e 101 件 |
| 実 Chrome（ダーク・1280px）：削除の確認・キーの作成・招待者の追加のモーダル | 目視。削除の確認の初期のフォーカスは「やめる」。Esc で、何も実行せずに閉じる |

確認していない範囲：Safari・Firefox での `<dialog>`、実際のフォーカスの閉じ込め、画面読み上げ、スマホ幅（390px）での各モーダルの目視。

### 2026-12-08：設計原則（`docs/design-principles.md`）の観点でのリファクタリング

分析（読み取り専用の調査を 4 範囲：ホストのサーバー・管理画面・CLI・回答者の画面と共有ロジック）→ 振る舞いを変えない範囲だけ実施。

| 範囲 | やったこと |
|---|---|
| ホストのサーバー | 共同回答への通知の取りこぼしを防ぐ `notifyRoomChanged`（管理 API と MCP の両入口が使う。削除は削除前の `share` を保持）／`host/app.ts` 947 → 689 行（管理 API のルートを `admin-routes.ts` へ）／定義の検査の抽出（`checkDefinition`）／招待者の回答の印を Map で索引化／`firstError` の共有 |
| 管理画面 | `api.ts`（699 行）を `api/` の 7 ファイル（ドメイン別）に分割／`invites.ts` 345 → 150 行（追加フォーム・行操作を部品へ）／名前の制約の独立（`name-rule.ts`）／秘密のコピー欄の共通化（`secret-field.ts`） |
| CLI | 失敗の判別共用体 `HostApiFailure`（表示は現行と同じ文字列）／`--out` の解決の共通化／`help.ts`（1047 行）を `help/` に分割（148 通りの出力が、分割前後でバイト単位で一致）／`apply` の stdin と JSON の失敗を区別／名前・ID の解決とパスワード欄の共通化 |
| 回答者の画面と共有 | 回答 entry の取り込みの共通化（ダミーの DTO を廃止）／`app-store.ts` 758 → 637 行（共同回答の操作を `room-actions.ts` へ）／`patchAnswer` の型を補足・意見・ピンに限定／外観のブラウザ接続を `shared` から `appearance/` へ（`shared` は純粋に） |

あえてやらなかったもの（調査の結論）：3 つのリポジトリ実装の統合、秘密処理の一律化、`mcp-tools.ts` の JSON Schema と zod の統合、集計の再走査の最適化、`z.catch` の厳格化（仕様の判断が要る）、`run.ts` の一括 `catch`（Defect の扱いの変更）、`admin.css` のダーク色の二重定義の整理、`parts/` の一括改名。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e` | 問題なし。vitest 1300 件（新規 3 件：通知）・e2e 101 件 |
| `host dev` の実動作：公開（invite）→ 招待者の追加 → API キー → MCP `oshiete_list_invites` → 管理 API（認証なし・キーは 401）→ `host invite list`・`help host invite` | 変更前と同じ結果 |

気づいたこと（未対応）：CLI の `key.ts` が、キー名の検査に `invite-names`（招待者の名前の検査）を使っている（管理画面で直した依存の向きと同じ）。調査の分析は静的な読み取りで、循環 import の網羅検査は `app/test/architecture.test.ts` に任せている。

### 2026-12-09：回答ファイルの取り込み（0.7.4）

オフラインの HTML で集まった回答ファイル（`.md`・`.json`）を、ホストのアンケートに取り込める。(A) 管理者の取り込み（管理画面「回答一覧」のモーダル・`oshiete host import`・`POST /api/admin/surveys/:id/import`）。(B) 共同回答でも、回答者の画面の「回答ファイルを読み込む」が使える。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e` | 問題なし。vitest 1352 件・e2e 102 件（新規：取り込み 16＋`host dev` 1＋リポジトリ契約 2×3＋CLI 12＋管理画面 11＋共同回答 6＋e2e 1） |
| `host dev`＋CLI：`host import --dry-run`（4 ファイル） | 取り込む 2・取り込めない 2（`.csv`＝拡張子、別のアンケート＝`surveyMismatch`）。何も書かない |
| 取り込み → もう一度 | 1 回目 `imported: 2`・2 回目 `duplicates: 2`（増えない）。`host status` の回答者は 2 人・提出 2 |
| 実 Chrome：管理画面の回答一覧に [回答ファイルを取り込む]。選ぶと、プレビュー（重複・取り込めない〔理由〕）。`imp_…` の回答に「取り込み」の印 | 目視 |
| 共同回答のアンケートを実 Chrome で開き、「回答ファイルを読み込む」→ 確認（「上書きされる質問は 13 問です」）→「読み込む」 | 部屋に、`匿名` の回答が入った（`/api/s/<id>/room`） |
| 共同回答・招待のアンケートに `host import` | `409 import-unsupported` |

確認していない範囲：実際の Cloudflare での 200 ファイルの取り込み、D1 の 1 回の `batch` に載るサイズ（約 1MB×200 件）、Safari・Firefox、ドラッグ＆ドロップの実機、招待のアンケートへの取り込み（未対応）。

### 2026-12-09：共同回答で、メニューから「ファイルから読み込む」が出ない不具合（0.7.5）

共同回答では、導入画面の「回答ファイルを読み込む」だけが入口で、質問の画面に入ると、二度と読み込めなかった（メニューの「ファイルから読み込む」を、共同回答で隠していた）。`canEdit` のとき、共同回答でも、メニューに出すようにした（「最初からやり直す」は、共同回答では出さないまま）。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e` | 問題なし。vitest 1355 件・e2e 102 件（新規 3 件：共同回答のメニュー・参照のみで出ない・配布の提出後の完了画面） |
| 実 Chrome（`host dev`）：共同回答で、導入画面／取り込み直後／回答の確認／提出後／再読み込み後のメニュー | すべて「ファイルから読み込む」が出る |

確認していない範囲：Safari・Firefox。

### 2026-12-09：「モード × 状態 × 入口」の食い違いの監査（0.7.6）

「共同回答では、メニューの『ファイルから読み込む』が、質問の画面に入ったあと出ない」と同じ種類の不具合（ある機能の入口が、モード・状態・画面の組み合わせで、隠れる／出ない／出ても動かない）を、3 範囲で監査した。能力の表を、**表駆動のテスト**にして固定した（`test/web/capabilities.test.tsx`・`test/host-admin/capabilities.test.ts`・`test/host/capability.test.ts`）。

| 範囲 | 見つけて直したもの |
|---|---|
| 回答者の画面 | 共同回答で、導入画面で入れた名前が、左の一覧やメニューから質問へ入ると「匿名」になる／導入画面の読み込み・やり直しの条件が、メニューとずれていた（`canReset` を共有）／「やり直す」「読み込む」の確認を開いている間に参照のみになると、書き換わった／参照のみの共同回答の確認画面の「あなたの回答は」／書き出しの説明が、参照のみでも「続きから」と約束 |
| 管理画面 | 共同回答の「削除」が、出るのに効かなかった（出さない・理由を言う）／招待の追加・削除・再発行のあと、頭の統計が古いまま／パスワードを変えても、頭の表示が古いまま／期限切れの「公開中にする」が、効かないのに成功と出る／モーダルを閉じたあとのフォーカスが `body` に落ちる／文言の食い違い（招待に「パスワード」）／取り消し済みの招待者に「取り消し」／参照のみの一言が設定画面で消える |
| サーバー・CLI・MCP | パスワードを外したあと、再入場で匿名 ID が変わり、自分の回答に戻れない／削除して同じ ID で公開し直すと、旧クッキーが新しいパスワードをすり抜ける（クッキーの `iat` で無効に）／期限切れを「公開中」に戻しても書けないことを、CLI・MCP が知らせない（`note`）／パスワードのクッキーが、http の `host dev` でも `Secure`（Safari で入れない → https のときだけ） |

管理 API と MCP の入口ごとの可否（3 種のモード × 4 状態 × 12 操作）、回答者の API（3 種の保存先：メモリ・ファイル・D1+Durable Object）の可否は、同じ結果になることを、テストで固定した。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e` | 問題なし。vitest 1766 件・e2e 103 件 |
| 実 Chrome（回答者の画面・管理画面） | 確認した |

直さず、報告したもの（判断が要る）：AI モードで `close` したあとも、`PUT state`（自動保存）が通る（`design.md`・SPEC F30 は「断る」。実装と `session.test.ts` は「許す」）／共同回答でパスワードを変えても、接続中の SSE は止まらない／狭い画面（560px 以下）で、ヘッダーの「…まで」が隠れる／開いたままのタブで、招待者が取り消されると、「サーバーにつながっていません」の表示になりうる（未確認）。共同回答の部屋のリセットは、作らない（A：削除を出さない）。

確認していない範囲：実際の Cloudflare・Access、AI モードの実 Chrome、Safari・Firefox。

### 2026-12-10：回答の表示を、回答の形式ごとに見やすくした（0.7.7）

回答者の「回答の確認」画面と、管理画面の回答の詳細・回答一覧・集計の自由記述が、すべて同じ文字の塊（`textOf` を 1 つの `pre-wrap`）だった。`shared` に、純粋な「回答の見せ方のモデル」`AnswerView`（10 種）と `QuestionKind.view` を足し、web と管理画面が同じモデルを描く。`textOf`・`markdown`・回答ファイルの形式・CSV は変えていない。

| 確認 | 結果 |
|---|---|
| `pnpm build` → `typecheck` → `lint` → `test` → `test:e2e`（2 回） | 問題なし。vitest 1844 件・e2e 112 件（2 回とも）。新規：shared 24・web 16・管理画面 39・e2e 9 |
| 実 Chrome：回答者の確認画面（全 13 種のフィクスチャ） | 選択肢＝チップ／はい＝✓／段階＝メーター／順位＝バッジ＋「順位なし」／配分＝積み上げバー＋項目ごとのバー／行列＝表／compare＝案名つきの意見とピン本文／未回答・答えたくない＝薄いチップ。一覧の上に要約とトグル |
| 実 Chrome：管理画面の回答の詳細（モーダル）・回答一覧（幅 1180・390、ライト・ダーク） | 質問ごとのカード・前／次の回答・削除。目視 |
| e2e：確認画面の横はみ出し（1180・390・320 × ライト・ダーク） | なし |

メモ：HostWeb の全体実行で、`collab.spec.ts` の時間依存の 1 件が 1 回だけ失敗した（単独の再実行は 12 件とも通り、親の全体実行は 2 回とも通った）。確認していない範囲：印刷の実機の見た目・色覚、実際のキーボード操作でのフォーカストラップ、Safari・Firefox。

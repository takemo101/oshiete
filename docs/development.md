# 開発手順

作業規約は [AGENTS.md](../AGENTS.md)。契約は [design.md](design.md)、設計原則は [design-principles.md](design-principles.md)。この文書は、**実行・検証・進め方（mikan の Issue 進行・GitButler・PR）**の手順。rikai の [開発手順](https://github.com/takemo101/rikai/blob/main/docs/development.md) の運用に倣った（利用者の判断：2026-12-02）。

## 開始時の読取り順

1. [AGENTS.md](../AGENTS.md)
2. 依頼に関係する [design.md](design.md) の節と、[design-principles.md](design-principles.md) の該当の節
3. 変更対象のコードと、そのテスト
4. 実装の状態・確認した範囲は [verification.md](verification.md)

## 環境

- Node.js 22.12 以上・pnpm（`packageManager` は `pnpm@12.11.2`）。利用者（スキルを使う人）には、Node.js 22 以上だけが要る。
- 開発の依存は `app/package.json` の devDependencies（`pnpm install`。ルートの `package.json` には、依存を書かない）。
- スタック：TypeScript・React 19・Vite・Tailwind CSS 4・Zustand・zod・Hono・marked＋DOMPurify・mermaid・Vitest・Playwright・Biome・esbuild。
- 実際のブラウザでの確認は、システムの Google Chrome（Playwright の `channel: 'chrome'`。ブラウザのダウンロードはしない）。

## 実行

```bash
pnpm install
pnpm dev                  # 画面の開発サーバー（vite。AI モードの確認には、別に oshiete のサーバーが要る）
pnpm build                # 画面（skills/oshiete/public/app.html）と CLI（skills/oshiete/oshiete.js）をビルドする
node skills/oshiete/oshiete.js --help
```

**`pnpm build` は、`skills/oshiete/` を書き換える**（生成物。コミットする）。見本の `skills/oshiete/examples/sample.html` は、`pnpm build` のあとに `pnpm build:examples` で作り直す（画面か、`sample.survey.json` を変えたとき。テストは見ない）。試すだけなら、`pnpm --dir app exec tsx scripts/build-web.ts --outdir /tmp/…`・`scripts/build-cli.ts --outdir /tmp/…` で、別の場所に出す。

## 検証の入口

| 目的 | コマンド | 内容 |
|---|---|---|
| 自動テスト | `pnpm test` | vitest。`shared`（アンケート・回答・セッション）・`server`・`cli`・`web`（jsdom）・`architecture`・**契約（ゴールデンファイル）** |
| 型・規約 | `pnpm typecheck` ・ `pnpm lint` | tsc・biome |
| 実際のブラウザ | `pnpm build` → `pnpm test:e2e` | Chrome で、オフライン（`file://`）と AI モードの通し |

- **変更に応じて、確認の範囲を決める**：`shared` だけなら `pnpm test`。画面を変えたら、`pnpm build` と `pnpm test:e2e` も流す（スクリーンショットを、目で見る）。CLI・サーバーを変えたら、一時のプロジェクト（`--root /tmp/…`）で、`open`→回答→`poll`→`apply`→`close` を通す（終わったら `oshiete stop` と、一時のものの削除）。
- **ビルドの成果物が、古くなっていないこと**：テストが、ソースからビルドし直した結果と、コミット済みの `skills/oshiete/` を比べる。
- 検証の結果は、[verification.md](verification.md) に追記する（対象・環境・操作・観測・残る制約）。実際の Claude Code での通し・Safari・Firefox・Windows は、人間の確認待ち。

## 変更の進め方

振る舞いを変えたら、[SPEC.md](../SPEC.md) の該当の行（F-ID・状態）を、同じ変更で直す（F-ID は再利用しない）。

### 質問の種類を足す

1. `app/src/shared/survey/` に、種類のファイル（`QuestionKind`：parse・stateOf・textOf・clean・markdown）を足し、登録簿に並べる（足し忘れは型エラー）。
2. `app/src/web/features/question/` に、コンポーネントを足し、登録簿に並べる。
3. [design.md](design.md)・`skills/oshiete/references/schema.md`・`design-guide.md`・`examples/showcase.survey.json` を、同じ変更で直す。
4. 回答ファイル（`.md`）の行・`digest`・`collect` が、新しい種類を扱えること（テスト）。

### CLI のコマンド・出力を変える

出力 JSON のキーの削除・意味の変更は、**契約の変更**（SKILL.md が前提にしている）。キーの追加は、よい。SKILL.md・`references/live.md` を、同じ変更で直し、サンプルの入力を流して、AI が動けることを確かめる。

### データの形（定義・回答ファイル）を変える

互換を壊す変更は、バージョンを上げる（`oshiete.answers/2`）。**`upgrade` のアダプタを 1 か所に置き**、`app/test/fixtures/` に、旧版の実物（ゴールデンファイル）を残して、新しい実装で読めることをテストする（顧客の手元に、旧版の HTML と回答がある）。

### 同梱ライブラリの更新

`pnpm --dir app update <名前>` → `pnpm build` → `pnpm test`・`pnpm test:e2e`。mermaid を上げたら、`skills/oshiete/public/mermaid.min.js` とライセンスが更新されること、図が描けることを確かめる。新しい依存を足すときは、ライセンス・大きさ（単体 HTML のサイズに効く）・保守状況を確かめて、`docs/decisions.md` に理由を書く。

## mikan の Issue 進行

**初期化済み**（2026-12-02。`mikan init -k OSH -n oshiete`）。Issue の ID は `OSH-<番号>`。

- `.mikan/` 全体は Git 管理外（`.git/info/exclude`）のローカル作業状態であり、別の clone へ Issue やボード設定は引き継がれない。配下を直接参照・編集せず、文書のリンク対象にも含めない。Issue の読取り・Status 更新・Report 追加は **mikan MCP だけ**で行う（初期化だけが CLI の `mikan init`）。
- 使える機能は、`search_tools` で発見し、`get_tool_details` で schema と分類を確認する。読取り専用と分類されたものだけを `call_read_tool`、更新または未分類を `call_write_tool` から呼ぶ（rikai では、`get_issue` が未分類で、`call_read_tool` に拒否された）。
- **Issue の ID の接頭辞（`OSH`）を、作るたびに確かめる**。rikai で、プロジェクトのキーが既定の `MIK` に戻ることがあった（原因は未特定）。**この repo でも、`mikan init` の前に、`MIK` で初期化されていた**（誰が作ったかは、不明）。戻っていたら `mikan init -k OSH -n oshiete` をもう一度実行する（既存の Issue は消えない）。誤った ID の Issue は、`archived` に移して作り直す。
- 実装 Issue は **`backlog → ready → active → completed`** の順で進める。各遷移の直前に、現在の Status を再読取りし、期待する前状態と一致することを確認する。

| Status | 扱い |
|---|---|
| `backlog` | 候補。Issue があるだけでは着手許可にならない |
| `ready` | 対象範囲・前提・依存・[design.md](design.md) の条件・今回の操作権限を確認済み |
| `active` | 実装直前に移す。同時に active の実装 Issue は最大 1 件 |
| `blocked` | 未承認・前提不足・検査失敗・未解決レビュー・merge や同期の阻害などを、理由付きで記録する |
| `completed` | 必要な検証・レビュー・受け入れ、PR の normal merge、同期、Report が揃った後にだけ移す |

- 通常の流れ：実装 → 対象と失敗ケースの検証（[検証の入口](#検証の入口)）→ 独立レビュー → 指摘修正 → PR → `main` へ normal merge → **GitButler 同期（`but pull`。毎回）** → Report → Status を再読取りして `completed`。
- 検査失敗・未解決レビュー・未マージ・同期の未完了・受け入れの不足は、`active` または理由付き `blocked` に残し、完成を宣言して次の実装 Issue を開始しない。人間の確認（実際の Claude Code での通し・実際のマウス操作・ほかのブラウザ）は、別の判断として残る。Issue の完了は、製品全体の受け入れではない。
- Report に、対象と [design.md](design.md) の節、実行した確認と結果、独立レビューと指摘対応、PR・merge commit、同期結果、受け入れの範囲、未実施事項を記録する。詳細な証拠は [verification.md](verification.md) へリンクする。
- **Issue・Report・Status にも、顧客の回答・個人の情報・合言葉を書かない**（[AGENTS.md](../AGENTS.md#安全とプライバシーこの製品の不変条件)）。

## Git・GitHub・GitButler

基本のブランチは **`main`**（ローカルは、`master` から改名済み）。**GitButler（`but` 0.23）で進める**：target は `origin/main`。作業ツリー（HEAD）は、適用中のブランチの数で変わる：0 個なら `main`・1 個ならそのブランチ・**2 個以上を並行して適用したときだけ**、GitButler が管理する `gitbutler/workspace`（**手で動かさない**）。

**現状（2026-12-02）**：リモートは GitHub の `takemo101/oshiete`（public）。最初のコミットは、利用者の依頼で、`main` に直接作り、push した（GitButler は通していない。`but setup`（target を `origin/main` にする手順）は、まだ試していない）。**以降の変更は、下の `but` の流れ（専用の branch → PR → `main` へ merge）で行う。**

- **Git の書込みは `but`**。raw Git の `add`・`commit`・`checkout`・`merge`・`rebase`・`push` で書き込まない（読取りは可）。変更は、専用の branch に `but commit -b <branch> -m <message> <ids…>`。`main` へ直接 commit しない。新しい branch は `but branch new <名前>`。
- 変更の確認：`but diff`（未コミットの差分と ID）・`but status`（branch・commit の概観）。ID は、直前の出力からそのまま写す。
- 同期：`but pull`（target の更新を、適用中のブランチに取り込む）。先に確認したいときは `but pull --check`。
- **PR を merge したら、毎回、すぐに同期する**：`but pull` → `but status`（base が merge 後の `main`、統合された branch が消えている）。同期が済むまで、次の作業・PR を始めない。
- PR：`but pr new <branch> -F <message-file>`（push を含む）。PR を依頼されたときだけ作る。PR の target・head・差分を確かめてから、`main` へ normal merge する。admin・force・保護の迂回・`but land` による PR 回避をしない。PR の説明に、変更の内容・確認した範囲・**確認していない範囲**を書く（[verification.md](verification.md) と整合）。
- push・公開・リリース・認証は、利用者の依頼があるときだけ。**秘密・個人の情報（トークン・API キー・個人のパス・顧客の回答・サーバーの合言葉）をコミットしない**（コミットの前に確かめる）。`.oshiete/` は、`.oshiete/.gitignore` と、ルートの `.gitignore` で除かれる。
- コミットの作者は、リポジトリの設定（`user.name`・`user.email`）のまま。
- コミットの粒度：利用者に見える一つの変更（実装・文書）を、まとめて 1 commit。無関係な変更を混ぜない。メッセージは、何を・なぜ変えたかを 1 行目に短く（`feat:`・`fix:`・`docs:`・`chore:`）。
- 積んだ PR（スタック）・衝突の解決（`but resolve`）・`but unapply` は、**まだ試していない**。必要になったら、`but --help` で確かめてから、この節に書く。

## リリース

タグ・GitHub Release・配布物は、まだ決めていない。いまの配布は、リポジトリの clone と `install.sh`（`~/.claude/skills/oshiete/` へのコピー）、プラグインとして入れる（`plugin.json`・`.claude-plugin/`・`.agents/plugins/marketplace.json`・`package.json` の `pi`。対応するエージェントは [AGENTS.md](../AGENTS.md#対応するエージェント)）。リリースは、利用者の依頼があるときだけ。

### 版（プラグインの更新）

**利用者に見える変更（特に `skills/oshiete/` の中身）を `main` に入れるときは、ルートの `package.json` と `plugin.json` の `version` を、同じ値に上げる**（`app/test/plugin.test.ts` が、食い違いを検出する）。理由：omp・codex・agy などは、この版で、入れた複製を管理する（rikai で確認）。Claude Code は、`.claude-plugin/` に版がないので、git のコミットで更新される（`.claude-plugin/` に版を足さない）。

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
pnpm build                # 画面（skills/oshiete/public/app.html）・CLI（skills/oshiete/oshiete.js）・ホスト型の部品（skills/oshiete/host/）をビルドする
node skills/oshiete/oshiete.js --help
```

**`pnpm build` は、`skills/oshiete/` を書き換える**（生成物。コミットする）。`pnpm build` は、`build:web`・`build:cli`・`build:host` を順に動かす。`build:host`（`app/scripts/build-host.ts`）は、ホスト型のデプロイの材料（`worker.js`・`schema.sql`・`wrangler.template.jsonc`・`public/`・ライセンス）を `skills/oshiete/host/` に出す。見本の `skills/oshiete/examples/sample.html` は、`pnpm build` のあとに `pnpm build:examples` で作り直す（画面か、`sample.survey.json` を変えたとき。テストは見ない）。試すだけなら、`pnpm --dir app exec tsx scripts/build-web.ts --outdir /tmp/…`・`scripts/build-cli.ts --outdir /tmp/…`・`scripts/build-host.ts --outdir /tmp/…` で、別の場所に出す。

ルートの `justfile`（`just` が要る。`just` だけで、操作の一覧が出る）に、よく使う操作（開発の `build`・`check`・`test`・`e2e`・`verify`、ホスト型の `host-dev`・`host-deploy`・`host-publish`・`host-pull`・`host-destroy` など）が入っている。ホスト型の操作は、ルートの `admins.txt`（1 行目：`ユーザー名:パスワード`。Git の対象外）の、パスワードを読む（引数・シェルの履歴に残さない）。

## 検証の入口

| 目的 | コマンド | 内容 |
|---|---|---|
| 自動テスト | `pnpm test` | vitest。`shared`（アンケート・回答・セッション）・`server`・`cli`・`web`（jsdom）・`architecture`・**契約（ゴールデンファイル）** |
| 型・規約 | `pnpm typecheck` ・ `pnpm lint` | tsc・biome |
| 実際のブラウザ | `pnpm build` → `pnpm test:e2e` | Chrome で、オフライン（`file://`）と AI モードの通し |

- **変更に応じて、確認の範囲を決める**：`shared` だけなら `pnpm test`。画面を変えたら、`pnpm build` と `pnpm test:e2e` も流す（スクリーンショットを、目で見る）。CLI・サーバーを変えたら、一時のプロジェクト（`--root /tmp/…`）で、`open`→回答→`poll`→`apply`→`close` を通す（終わったら `oshiete stop` と、一時のものの削除）。
- **ビルドの成果物が、古くなっていないこと**：テスト（`app/test/build.test.ts`）が、ソースからビルドし直した結果と、コミット済みの `skills/oshiete/`（`oshiete.js`・`public/app.html`・`host/` の中身）を比べる。`host/worker.js` に `node:*` の import がないことも、同じテストが確かめる（Workers では動かないため）。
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

基本のブランチは **`main`**。リモートは GitHub の `takemo101/oshiete`（public。`main` は保護していない）。最初の 2 コミットは、利用者の依頼で、`main` に直接作った。**以降の変更は、専用の branch → PR → `main` へ merge** で行う。

**GitButler（`but` 0.23）の流れ**（使い捨ての clone で確かめた：[verification.md](verification.md#2026-12-02gitbutlergithub-の流れ使い捨て-clone-で確認)）。`but setup` は要らない（target `origin/main` は設定済み）。

```bash
but branch new <b>                          # 変更ごとに 1 つ
# …編集…
but status --json | jq -r '.uncommittedChanges[]|"\(.cliId) \(.filePath)"'   # ID を確かめる（`but diff` でもよい）
but commit -b <b> -m "docs: …" <ID…>
but pr new <b> -F <message-file>            # push して PR を作る（1 行目が題）
gh pr merge <N> --merge                     # merge。--delete-branch は付けない（下の「落とし穴」）
gh api -X DELETE repos/takemo101/oshiete/git/refs/heads/<b>   # リモートの branch を消す
but pull && but status                      # すぐ同期：merge 後の main が base、統合された branch は消える
```

- **HEAD の規則**：`main` で `but branch new` すると、HEAD はその branch（単一 branch）。2 つ目の branch を作るか `but apply` すると `gitbutler/workspace`（**手で動かさない**）。最後の 1 つを `but unapply` すると `main` に戻る。`gitbutler/workspace` を抜けるには `but teardown --checkout-to main`、戻るには `but switch --workspace`。
- **commit の指定**：branch が 2 つ以上あるときは `-b <branch>` が必須（なければ「Unclear where to commit」）。ID は、直前の `but status` の出力から写す。
- **PR の直し**：`but absorb`（先に `--dry-run`）→ `but push <b>`。push の「review synchronization failed」の警告は出るが、push 自体はできる。
- **衝突**：`but apply` が、適用中の branch と衝突するときは断られる。`but pull` で衝突すると commit が `{conflicted}` になる。`but resolve conflicts` で一覧、`echo "<本文>" | but resolve apply <file>:<N> --commit <branch>` で解く（`--ours` は新しい base・`--theirs` は commit 側。この 2 つは試していない）。
- **merge の方法**：merge commit・squash・rebase のどれでも、`but pull` は統合済みと判定する。このリポジトリは、**通常の merge（`--merge`）**。admin・force・保護の迂回・`but merge`（レビューを飛ばす）をしない。`but pr merge` というコマンドは、ない。
- **落とし穴**
  - `gh pr merge|close --delete-branch` は、**ローカルの git ref も消す**（GitButler の積み上げが壊れる）。使わない。
  - **raw の `git commit`**：`gitbutler/workspace` 上でやると、以後 `but` が失敗する（`but teardown` で、その commit は取り消され、変更は残る）。`main` 上でやると、`but` が `main` を 1 つの branch として扱い、次の branch がその上に積まれる。`main` に commit しない。
  - GitHub のネイティブの PR スタック（`but branch new -A`＋`but pr new`）は、`gh pr merge` が通らない（非同期 merge API が必要で、下位の PR も一緒に merge される）。**利用者が頼むまで、積んだ PR は作らない。**
  - 空の branch は、commit するまで「(merged upstream)」と出る。
- **エージェントのセッションも、`but` で統一する**（2026-12-07 の判断）：セッションの `commit` ヘルパーや、raw の `git commit`・`git push` は使わない（`gitbutler/workspace` 上で raw の `git commit` をすると、`but` が壊れる）。流れは上の `but branch new` → `but commit -b` → `but pr new` → `gh pr merge --merge` → `but pull`。変更した複数のファイルは、`but status --json` の `uncommittedChanges[].cliId` を、まとめて `but commit` に渡す。
- push・公開・リリース・認証は、利用者の依頼があるときだけ。**秘密・個人の情報（トークン・API キー・個人のパス・顧客の回答・サーバーの合言葉）をコミットしない**（コミットの前に確かめる）。`.oshiete/` は、`.oshiete/.gitignore` と、ルートの `.gitignore` で除かれる。
- PR の説明に、変更の内容・確認した範囲・**確認していない範囲**を書く（[verification.md](verification.md) と整合）。PR の target・head・差分を確かめてから merge する。
- コミットの作者は、リポジトリの設定（`user.name`・`user.email`）のまま。
- コミットの粒度：利用者に見える一つの変更（実装・文書）を、まとめて 1 commit。無関係な変更を混ぜない。メッセージは、何を・なぜ変えたかを 1 行目に短く（`feat:`・`fix:`・`docs:`・`chore:`）。

## リリース

配布の本体は、**リポジトリ**（プラグインとして入れる・clone して `install.sh`）。**タグと GitHub Release は、作らない**（2026-12-03 の判断。更新の判定に使われるのは、下の「版」だけ）。作るのは、利用者の依頼があるときだけ。

1. **版を上げる**（下の「版」）：`package.json` と `plugin.json` の `version` を同じ値に。`pnpm build` → `pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e`。
2. **PR → `main` へ merge**（上の流れ）。merge したら、`main` の最新を取り込む。

プラグインの対応エージェントは [AGENTS.md](../AGENTS.md#対応するエージェント)。

### 版（プラグインの更新）

**利用者に見える変更（特に `skills/oshiete/` の中身）を `main` に入れるときは、ルートの `package.json` と `plugin.json` の `version` を、同じ値に上げる**（`app/test/plugin.test.ts` が、食い違いを検出する）。理由：omp・codex・agy などは、この版で、入れた複製を管理する（rikai で確認）。Claude Code は、`.claude-plugin/` に版がないので、git のコミットで更新される（`.claude-plugin/` に版を足さない）。

**版の番号は、`0.1.1` から始める**（2026-12-03。以前の `0.2.0`・`0.3.0`・`0.3.1` は、公開前の仮の番号で、タグ・Release はない。公開済みの複製で、番号が下がる場合は、各エージェントの「更新」が効かないことがあるので、入れ直す）。以降は、利用者に見える変更ごとに、パッチ（`0.1.2`）から上げる。

**版は、細かく、パッチ（`0.7.x`）で上げる**（2026-12-09、利用者の指示）：機能の追加でも、マイナー（`0.8.0`）には上げず、`0.7.4`・`0.7.5`…と、1 ずつ上げる。マイナー・メジャーに上げるのは、利用者が決めたときだけ。タグ・Release は作らない。

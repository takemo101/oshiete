# 判断の記録

引き継ぎ書の「次のエージェントに考えてほしいこと」への答えと、その後のユーザーの要望（質問に Markdown・Mermaid・画像／AI モード）の扱い。

## 1. 既存品（Local Form Builder など）か、自作か → **自作（スキル＋単体 HTML）**

| 見た点 | 既存品 | 自作 |
| --- | --- | --- |
| 質問の種類 | Local Form Builder は、基本の入力欄が中心。条件分岐なし | 12 種類（選択・段階・順位・マトリクス・配分・リスト…）と条件分岐（`showIf`） |
| 質問の中身 | 文字が中心 | Markdown（表・画像）と Mermaid の図 |
| AI との往復 | なし（Criteria は、回答のコピーだけ） | 回答ファイル（`.md`）を AI が読む／AI モードで、答えを見て次の質問を足す |
| 保存データ | CSV/JSON | **読める Markdown ＋ 読み戻し用 JSON を 1 ファイルに** |
| 配布 | 1 | 1（依存を同梱した単体 HTML） |

既存品は、どれも「AI が、答えに応じて質問を作る」ところまでの設計ではなかった。SurveyJS は、定義が**大きく**（Creator は有料）、AI が書くには冗長で、単体 HTML にまとめる手間も要る。購入・有料契約はしない制約にも合わない。

## 2. 共通 JSON の形式 → **最小の自前形式**（SurveyJS 互換にしない）

- AI が**短く・間違えずに**書けること、を優先した（選択肢は `["毎日","週1"]` の省略形でもよい）。型の名前は、rikai の `ask`（`single_choice`/`multi_choice`/`yes_no`/`scale`/`free_text`）に近い意味で、`single`/`multi`/`yesno`/`scale`/`text` とした。
- 検査・正規化・書き出しは、**1 つのファイル `runtime/core.js`** に集め、ブラウザ（単体 HTML）と Node（CLI）で**同じコード**を使う（定義のハッシュも、両方で同じ値になる。テストで確認）。
- SurveyJS からの変換は、作らない（必要になったら、一方向の変換を足す）。

## 3. 回答データの形 → **`.md` が主、`.json` は同じ中身**

要望：「保存データを見て、何を回答したか丸わかり」「JSON のような構造化データと、md の両方として使いたい。なるべく md」。

- `.answers.md`：質問文・**選択肢（選ばなかったものも `- [ ]` で）**・回答・補足が、そのまま読める。末尾に、読み戻し用の JSON（` ````json oshiete-answers `）。**1 つのファイルで、人が読め、AI が読め、画面に取り込める。**
- `.answers.json`：同じ中身。CLI も画面も、どちらも読む。
- 回答ごとに、状態（回答／途中／わからない／答えたくない／未回答／条件で非表示）を持つ。**「わからない」と「未回答」と「答えたくない」を、AI が区別できる**のが、データの要。
- 末尾の JSON だけが「読み戻される正」。上の読める部分を、手で直しても、読み戻されない（ファイルにそう書く）。

## 4. 顧客環境の `file://` での localStorage → **Chrome だけ確認。他は保険で守る**

**確認したこと**（Chrome・Playwright で `file://`）：入力 → リロードで復元。**別の場所にコピーした同じ HTML でも、回答が引き継がれた**（[推測] Chrome は、ローカルファイルを同じ保存領域で扱う）。

**確認していないこと**：Safari・Firefox・Edge・企業のポリシーで保存が制限された環境。メールの添付を、そのまま開いたときの挙動（プレビューや一時フォルダで、場所が変わる）。[推測] ブラウザによっては、ファイルの場所ごとに保存領域が分かれる、または、保存できない。

**対策**（入れたもの）：

1. 保存の鍵に、**アンケートの `id`** を使う（場所に依存しない）。定義が変わっても（ハッシュが違っても）、**同じ id・型の質問だけ引き継ぐ**。
2. 保存が使えなければ、**常時の警告**と、閉じるときの確認。
3. **途中でも書き出せる回答ファイル（.md）を、そのまま「続きから」に使える**（ファイルから読み込む）。localStorage が当てにならなくても、ファイルで続けられる。
4. 渡すときの案内：**「HTML をデスクトップなどに保存してから開く」**（SKILL.md に書いた）。
5. IndexedDB は、同じ origin の制約で、`file://` の問題を解決しないので使わない。

## 5. AI インタビュー → **Claude Code の対話だけにせず、「AI モード」を作る（ただし、自由なチャットではなく、選択式の質問画面）**

- 要望：AI による利用者への確認でも使いたい／参考プロジェクト（rikai）のような、ちょっとしたサーバー方式。
- 実装：`oshiete open` → 127.0.0.1 のサーバー ＋ 同じ画面。相手が「AI に送る」→ AI が `poll` で受け取り、`apply` で**次の質問（節）を足す**。rikai の `poll`/`apply`/`pull`/`status`/`stop` に合わせた。
- 画面は、**チャットではなく質問画面**にした：選択肢・図・表で聞けて、答えの粒度が揃い、回答ファイルにそのまま残る。AI のメッセージは、足した節の `description`（Markdown）として出る。
- 専用のチャット画面（assistant-ui・Vercel AI SDK）は、作らない：API サーバーと鍵が要り、「ファイルで渡す」顧客には使えない。必要になれば、AI モードの上に足せる。
- 相手が目の前のユーザー本人なら、`AskUserQuestion` のような選択式ツールで、直接聞くのでもよい（SKILL.md に書いた）。

## 6. Markdown・Mermaid・画像 → **質問・節・選択肢に書ける。単体 HTML に、すべて埋め込む**

- `md.js`：**エスケープしてから、自分で作ったタグだけを出す**描画（外部ライブラリなし）。`<script>`・`on*`・`javascript:` は、出ない（テスト 19 種）。
- Mermaid：`mermaid.min.js`（MIT・約 5.5MB）を、**使う定義にだけ**同梱（使わない HTML は 170KB 前後）。`securityLevel: strict`。AI モードでは、サーバーが配る。
- 画像：相対パスを、ビルド時に **data URI で埋め込む**（顧客の環境に、画像のファイルは要らない）。http(s) の画像は、ネットにつながらない相手には出ないので、警告する。

## 7. デザイン比較（`compare`）→ **pi-design-deck の要点を、質問の 1 つの type として取り込む**

参考：[pi-design-deck](https://github.com/nicobailon/pi-design-deck)（1 スライド 2〜4 案をプレビューで並べて選ぶ）。

| design-deck | oshiete |
| --- | --- |
| スライド（1 決定 = 1 画面） | `compare` の質問（ほかの質問と混ぜて、1 つのアンケートに入る） |
| プレビュー（code / mermaid / html / image） | 同じ 4 種に、`markdown` を足した 5 種 |
| `previewHtml`（素の HTML） | `html` ブロックを **`sandbox` の iframe ＋ CSP**（スクリプト・外部通信なし）で表示。顧客に渡す HTML の中で、AI が書いた HTML を動かさないため |
| 案ごとのフィードバック／ピン付きコメント | `notes`（案ごとの意見）・`pins`（位置 % つき）。**選ばなくても書き出す** |
| 画像の拡大・ズーム・ピン | 拡大ビューア（ズーム・パン・ピン） |
| generate-more（SSE で案を足す） | **AI モードだけ**：「別の案を見たい」→ `poll` に `kind: "more"` → `apply` の `addOptions` |
| 回答 `{slideId: label}` | 回答ファイルの `value`（案の id）＋ `notes` ＋ `pins`（`where`: 「案 A・画像 2」） |

**取り込まなかったもの**：モデルの選択・思考レベル（AI は、このスキルを動かしているエージェント自身）、スナップショットの保存・再読込（回答ファイルがその役）、スタンドアロン HTML の書き出し（オフラインの単体 HTML が、その役）。

## 8. 実装の構成 → **TypeScript のソースをビルドして、スキルに入れる**（rikai と同じ）

試作（vanilla JS）で、挙動と契約を固めたあと、保守できる構成に移した。

- **スタック**：TypeScript・React 19・Vite・Tailwind CSS 4・Zustand・zod・Hono・marked＋DOMPurify・mermaid・Vitest・Playwright・Biome・esbuild・pnpm（rikai と同じ流れ。人気・保守されているものだけ）。
- **配布物**：`skills/oshiete/oshiete.js`（esbuild で依存ごと 1 ファイルにした CLI）と、`public/app.html`（JS・CSS を全部埋め込んだ 1 つの HTML の「雛形」）。**利用者に `npm install` は要らない**。オフラインの単体 HTML も、AI モードの画面も、この 1 つの雛形から作る。React を含むため、単体 HTML は、試作より大きくなる（Mermaid なしで数百 KB の見込み。実測は README）。
- **設計原則**：okite-ai の原則から、このプロジェクトに合うものを選んだ（`docs/design-principles.md`）。特に、境界での parse・ID の branded 型・質問の種類ごとのモジュール・Result とエラーの分類・後方互換（ゴールデンファイル）・`Session` 集約と `SessionRepository`（インメモリ／ファイル）。
- **試作の扱い**：vanilla JS の試作は、移行中の挙動の参照に使い、移行が済んだので**削除した**（2026-12-02）。試作が書き出した回答ファイル・定義の実物は、後方互換の契約テストの fixtures（`app/test/fixtures/`）に残してある。

## 9. 入力の形式チェック → **誤りは「次へ」「完了」で止める。「AI に送る」は止めない**

- `text` の `inputType`（email・tel・url）と `number` の範囲は、形が誤っていると**回答済みに数えず（`partial`）**、必須でなくても「次へ」で進めない。確認画面の「完了」も、誤りが直るまで押せない。空欄と、「わからない」「答えたくない」は、誤りではない。
- 「AI に送る」は途中の回答を送る機能なので、誤りがあっても送れる。誤りは `partial` ＋ `answers[].invalid` で届き、AI は単なる途中と区別して読める。
- **`compare` の「案を選ばずに、意見・ピンだけ」は、未回答のまま**。途中にすると、後方互換のゴールデンファイル（`answers.v1.json`）が変わるため。
- 入力中は理由を出さない（入力欄を離れたとき、または「次へ」で止まったときから、入力欄の下に出す）。途中（まだ残りがある）の理由は、入力した直後から、やわらかい色で出す。

## 10. 作らなかったもの

- 有料のもの・外部サービスへの送信・メールの自動送信（回答は、**相手がファイルを書き出して返す**）。
- 回答の暗号化・署名・改ざん検出（回答ファイルは、平文の Markdown）。
- Safari・Firefox の実機確認（上記 4）。

## 11. 終えたセッションは再開しない

AI が `close` したあとは、サーバーは回答の保存・送信・`apply` を断る（変えない）。相手には、**読み取り専用の見返し**（完了画面の「回答を見る」・左の一覧・ベル・書き出し）を残す。

- 理由：「終わり」を、あとから変えられると、AI が読んだ回答と、画面の回答が食い違う（終えたあとの変更は、AI に届かない）。
- 続けたいとき：新しいセッションにする（`oshiete open`。前の回答は `followup` で引き継げる）。
- AI の側の規則：**相手が「終わり」と言ったときだけ `close`** する。ほかは、メッセージだけ返して、セッションを続ける（`SKILL.md`・`references/live.md`）。
- 採らなかった案：相手が直して再送すると、AI が再開する形。終えたことの意味が薄れ、直した分が AI に届かないまま残るおそれがある。

## 12. コードの見直し（2026-12-02）→ **規則は 1 か所、型で網羅、境界で分類**

3 人のレビュー（shared・server/cli・web）で出た点を、原則（`design-principles.md`）に沿って直した。外から見える動きは変えていない（下の「動きが変わったもの」を除く）。

- **規則を 1 か所に**：compare の意見・ピンの絞り込みは `fitOpinions`（`survey/kinds/compare.ts`）だけ。回答ファイルが定義に合うかは `fitOf`（`answers/fit.ts`）。「進ませない理由」は `blockingProblemOf`・`missingRequired`（`answers/status.ts`）。「答える質問か」は `isAnswerable`。質問の引き当ては `questionIndex`。画面とサーバーが共有する上限は `MORE_PROMPT_MAX` など、`shared` から出す。
- **種類の追加を、型で守る**：`QUESTION_TYPES`・`ANSWER_STATUSES` は as-const の配列から型を作る。CLI のコマンドは `COMMAND_NAMES` の `Record`、集計は `QuestionType` をキーにした表。足し忘れはコンパイルエラーになる。
- **正規化は種類ごとに 1 つ**：multi の `chosenIds`、allocate の `shares`、rank の `ranked`。状態・理由・文字・値は、すべてそこから作る。
- **境界**：`.server.json` の形は `server/server-info.ts` の 1 つの zod。`.oshiete/` の配置を知るのは `FileSessionRepository`（`filesOf`）だけ。`cli → server` の import は、組み立てのためで、意図したもの。`server → cli` は禁止（`architecture.test.ts`）。
- **`app-store.ts` の分割**：`store/{state,derive,page-check,live-merge,restore}.ts`。zustand の slices にはしていない（操作が内部の `show`・`commit` を共有するため）。
- **消したもの**：使われていない応答スキーマ・型、`findQuestion`、`evalCondition`・`sectionsOf` などの公開、`Opener`、`commands/files.ts`、メッセージのパネル（ベルとモーダルに置き換え）。
- **触らなかったもの**：meta.json・state.json の読み込みの stamp キャッシュ（効果を測っていない）、ビルドスクリプトの同梱ライセンスの導き方（`build-web` と `build-cli` の違い）。

動きが変わったもの（不具合の修正）：

- compare のピンで、範囲外の block・空の文は、保存・取り込みのどちらでも捨てる（以前は取り込みだけ残っていた）。意見・ピンの文は、保存のときも前後の空白を除く。
- allocate：負の数を合計に入れない（`{120, -20}` は、答え済みでなく途中）。multi：理由の数え方は、選ばれた実在の選択肢だけ。rank：文字（`.md` の表示）の重複を除く。
- `open`：ブラウザを起動できなかったときは `opened: false` と警告を返す（以前は常に `true`）。
- `stop`：プロセスへの kill が `ESRCH` 以外で失敗したら、`.server.json` を消さずにエラーにする。
- `collect`：読めないファイルの理由の文面を統一。CSV の書き出しは原子的。

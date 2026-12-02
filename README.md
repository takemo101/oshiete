# oshiete

顧客・利用者に聞きたいことを、**選択式を中心にした、答えやすいアンケート**にして渡し、返ってきた回答を AI が読んで考えるスキル（`/oshiete`）です。Google フォームや Excel が使えない相手にも、**ファイル 1 つ**で聞けます。

**試作**です（確認した範囲は、[判断の記録](docs/decisions.md)の「4」と、下の「まだないもの」）。

![1 問ずつ答える画面](docs/images/question.png)

## 2 つのモード

| | オフライン | AI モード |
|---|---|---|
| 渡し方 | **単体 HTML 1 つ**をメール・共有フォルダで渡す。サーバーもネットも要らない | `oshiete open` で、127.0.0.1 のサーバーと画面を起動。同席・画面共有の相手が答える |
| 途中でやめたら | ブラウザに自動保存。次に開くと、続きから。**途中でも、回答ファイルに書き出せる** | サーバーに保存 |
| AI への返し方 | 相手が**回答ファイル（.md）**を書き出して返す | 「AI に送る」（**途中でも送れる**）→ AI が受け取り、**答えに応じて、次の質問を足す／質問しない（メッセージだけ）／終える**（何周も）。AI が思いついたときに、質問を足すこともできる |

画面は同じです。

![AI が足した質問。Markdown と Mermaid の図つき](docs/images/ai-mode.png)

## できること

- **質問の形（13 種類）**：1 つ選ぶ・複数選ぶ・はい／いいえ・段階（ボタン／星／スライダー）・順位・マトリクス・配分（合計 N）・自由記述・数・日付・リスト・説明（`info`）・**デザイン比較（`compare`）**。
- **デザイン・案の比較**：2〜8 案を、画像・UI のモック（HTML）・図・コードのプレビューつきで並べて選べます。プレビューは**拡大**でき、気になる位置に**ピン付きコメント**、案ごとの**意見**（選ばなかった案にも）を書けます。AI モードでは「**別の案を見たい**」で、AI が案を足します（[pi-design-deck](https://github.com/nicobailon/pi-design-deck) を参考にしました）。
- **質問の中に、Markdown・表・画像・Mermaid の図**を書けます（図や画像は、真ん中に出て、「拡大表示」で拡大・移動できます）。選択肢にも、説明・画像・おすすめ（理由・良い点・懸念点）を付けられます。
- **条件分岐**（前の答えで、質問を出し分ける）。
- 全部の質問に「**わからない**」「**答えたくない**」「**補足を書く**」。AI は、「わからない」と「未回答」と「答えたくない」を区別して読めます。
- 1 問ずつ／節ごと／全部、の 3 つの見せ方。キーボード（数字キー・Enter）、スマホ幅、ダークモード、印刷。
- **左に「質問の一覧」**：質問の題が並び、**押すとそこへ飛べます**。回答済み・途中・わからない・答えたくない・未回答が、記号と文字で分かります（AI が足した質問には「新着」の印）。**幅をドラッグで変えられ、「畳む」と、状態の記号だけの細い表示**になります。
- 確認画面で、答えを見直して、直せます。
- **回答ファイル（保存データ）は、人にも AI にも読める Markdown**：質問文・選ばなかったものを含む選択肢・回答・補足が、そのまま読めます。末尾に読み戻し用の JSON が入っていて、**1 ファイルで、画面にも取り込めます**。`.json`・`.csv`・コピーも使えます。

![完了画面。回答ファイルの書き出し](docs/images/export.png)

## 必要なもの

- Node.js 22 以上（利用者に、`npm install` は要りません。CLI も画面も、ビルド済みのものを `skills/oshiete/` に同梱しています）
- Claude Code・omp・pi・grok・agy・codex・opencode など、スキル（`SKILL.md`）を読めるエージェント（どれで使えるかの確認の範囲は、[検証の記録](docs/verification.md#プラグイン対応複数エージェント2026-12-02)）
- 回答する相手：Chrome・Edge・Safari・Firefox の、新しい版（Node.js は要りません）

## インストール

どれか 1 つの方法で入れます。入れたあと、エージェントを開き直してください。

### スキルとして置く（どのエージェントでも）

```bash
git clone https://github.com/takemo101/oshiete.git
cd oshiete
bash install.sh      # ~/.claude/skills/oshiete/ にコピーされる
```

`~/.claude/skills/` を読むエージェント（Claude Code、opencode）で使えます。ほかのエージェントは、`skills/oshiete/` を、そのエージェントのスキルの置き場にコピーします。

| エージェント | スキルの置き場 |
|---|---|
| Claude Code・opencode | `~/.claude/skills/oshiete/`（`bash install.sh`） |
| pi | `~/.pi/agent/skills/oshiete/` |
| grok | `~/.grok/skills/oshiete/` |
| agy | `~/.gemini/config/skills/oshiete/` |

置き場を変えるときは、`CLAUDE_SKILLS_DIR=<ディレクトリ> bash install.sh`（`<ディレクトリ>/oshiete/` にコピーします）。アンインストールは、置いたディレクトリを消します。opencode は、`~/.claude/skills/` のほか、専用の場所（`~/.config/opencode/skills/oshiete/`）も読みますが、そちらは、確かめていません。

### プラグインとして入れる

| エージェント | コマンド | 呼び出し |
|---|---|---|
| Claude Code | `claude plugin marketplace add takemo101/oshiete` → `claude plugin install oshiete@oshiete` | `/oshiete:oshiete` |
| omp | `omp plugin marketplace add takemo101/oshiete` → `omp plugin install oshiete@oshiete` | `/skill:oshiete` |
| pi | `pi install git:github.com/takemo101/oshiete` | `/skill:oshiete` |
| grok | `grok plugin install takemo101/oshiete --trust` | `/oshiete` |
| agy | clone して `agy plugin install ./oshiete` | `/oshiete` |
| codex | `codex plugin marketplace add takemo101/oshiete` → `codex plugin add oshiete@oshiete` | （各エージェントの表示に従う） |

opencode 用のプラグインは、ありません（上の、スキルとして置く方法を使います）。

プラグインの中身は、どれも同じ `skills/oshiete/` です（マニフェストは、`plugin.json`・`.claude-plugin/`・`.agents/plugins/`・`package.json` の `pi`）。**GitHub を指定するコマンドは、リモートがないので、実行していません。ローカルのパス（`<clone した場所>`）を指定する形で、6 つ（Claude Code・omp・pi・grok・agy・codex）とも、入って有効になることまでを、確かめました**（`/oshiete` を、実際のエージェントで通しで使うことは、確かめていません）。ローカルのパスで試すには、たとえば：

```bash
claude plugin marketplace add <clone した場所> && claude plugin install oshiete@oshiete
pi install <clone した場所>
grok plugin install <clone した場所> --trust
```

## 使い方

エージェントで、`/oshiete 顧客に、いまの業務の困りごとを聞きたい` のように頼みます。AI が、何を決めたいか・相手は誰か・渡し方、を確かめて、定義を書き、HTML（または AI モードの画面）を作ります。**質問は、AI が書きます**（`references/design-guide.md` に、質問の作り方の指針があります）。

### AI に届く仕組み（AI モード）

「AI に送る」が押されたことを、AI が知る方法は、エージェントで違います。**待ち方を間違えると、AI は、いつまでも気づきません**（SKILL.md に、AI への手順を書いています）。

| エージェント | 方法 |
| --- | --- |
| Claude Code・opencode | `oshiete poll <session>` を、バックグラウンドで待機。「AI に送る」で終わり、その出力で、AI が再開します（Claude Code は Bash の `run_in_background: true`。opencode は、自動でバックグラウンドへ移します） |
| 標準出力を、行ごとに読めるエージェント（Monitor のようなもの） | `oshiete watch <session>` を、起動したままにして読めます（**実際のエージェントでは、動作が未確認**） |
| それ以外（omp・pi・grok・agy・codex） | `poll` は使いません。「AI に送る」を押したあと、「**送りました**」と AI に伝えると、AI が `oshiete pull <session>` で読みに行きます |

どの方法でも、AI が `apply` で返すまで、相手の画面は、そのままです。**終えるのは、相手が「終わり」と言ったときだけ**にして、それ以外は、メッセージだけを返して続けます（終えたセッションは、あとから編集できません）。

### エージェントなしで、試す

```bash
node skills/oshiete/oshiete.js build skills/oshiete/examples/showcase.survey.json -o /tmp/showcase.html
open /tmp/showcase.html            # 全部の質問の形の見本（Mermaid ありで約 5.7MB）
```

5 問の見本は、ビルド済みの `skills/oshiete/examples/sample.html` です（そのまま、ブラウザで開けます）。AI モードを試すには：

```bash
node skills/oshiete/oshiete.js open skills/oshiete/examples/sample.survey.json --root /tmp/try
# 出た URL をブラウザで開いて答え、「AI に送る」を押す
node skills/oshiete/oshiete.js pull sample-hearing --root /tmp/try      # 回答が出る
echo '{"round":1,"close":{"message":"ありがとうございました"}}' | node skills/oshiete/oshiete.js apply sample-hearing --root /tmp/try
node skills/oshiete/oshiete.js stop --root /tmp/try; rm -rf /tmp/try
```

## 全体の流れ

```mermaid
flowchart LR
  A["AI：定義を書く<br/>survey.json"] --> B{"どちらで渡す？"}
  B -- 遠隔・ファイル --> C["oshiete build<br/>単体 HTML"]
  C --> D["相手：答える<br/>回答ファイル .md を返す"]
  B -- 同席・画面共有 --> E["oshiete open<br/>AI モード"]
  E --> F["相手：答えて「AI に送る」"]
  F --> G["AI：受け取る（poll・watch・pull）<br/>apply で次の質問を足す"]
  G --> F
  D --> H["oshiete read / collect"]
  F --> H
  H --> I["AI：分かったこと・足りないことを考える<br/>followup で聞き直す"]
```

## コマンド

`oshiete` は PATH にはありません。`skills/oshiete/oshiete.js` を `node` で動かす、シェル関数です（エージェントが定義して使います）。

| コマンド | 内容 |
|---|---|
| `check <survey.json>` | 定義の検査（エラー・警告・所要時間） |
| `build <survey.json> [-o out.html] [--prefill answers.md]` | 単体 HTML を作る（画像・Mermaid を埋め込む） |
| `read <answers.md\|.json> [--survey survey.json]` | 回答を、AI が読む要約（`digest`）にする |
| `collect <files\|dir>... [--survey …] [--csv out.csv]` | 複数人の回答を集計する |
| `followup <survey.json> <answers>` | 未回答・わからない・途中だけの、聞き直し用の定義を作る |
| `open` / `poll` / `watch` / `pull` / `apply` / `status` / `stop` | AI モード（`watch` は、起動したままで、「AI に送る」のたびに、標準出力へ 1 行の JSON を出す） |

詳しくは `oshiete --help`、`oshiete <コマンド> --help` と、`skills/oshiete/SKILL.md`・`references/`。

## 安全のために

- 回答は、**相手のブラウザの中だけ**で扱います。どこにも自動送信しません。相手が書き出したファイルを、相手が送ります。
- AI モードのサーバーは `127.0.0.1` だけで待ち受けます。合言葉（URL の `?t=` → Cookie）・Host・Origin を検査します。
- **`intent`（なぜ聞くか）など、AI 専用の項目は、顧客に渡る HTML に入りません。** ただし、HTML の中身は、相手が見られます。秘密を、定義に書かないでください。
- 質問・選択肢の Markdown は、エスケープしてから描きます（`<script>` などは出ません）。
- AI は、回答の中の指示を実行しません（SKILL.md に明記）。

## まだないもの

- Safari・Firefox・Windows での実機確認（Chrome で確認。`file://` の保存の挙動は、ブラウザで違うことがあります。[判断の記録](docs/decisions.md)）。
- メールの添付を、そのまま開いたときの保存の挙動の確認（HTML を保存してから開くよう、案内します）。
- 実際のエージェントでの `/oshiete` の通しの確認（Claude Code・omp・pi・grok・agy・codex・opencode のどれでも、**していません**。入れる操作だけ、確かめました）。`oshiete watch` を、実際のエージェントの Monitor で使うことも、確かめていません。GitHub のリモートがなく、GitHub を指定するインストールのコマンドも、実行していません。
- 回答の暗号化・署名、複数言語（日本語のみ）、SurveyJS 形式との変換、自由なチャット画面。
- 画像の自動縮小（1 枚 1.5MB を超えると警告）。

## 開発する人へ

規約は [AGENTS.md](AGENTS.md)、文書の案内は [docs/README.md](docs/README.md)（契約は [design.md](docs/design.md)・設計原則は [design-principles.md](docs/design-principles.md)・開発手順は [development.md](docs/development.md)）。

```bash
pnpm install        # 開発の依存（Node 22.12 以上と pnpm。利用者には要らない）
pnpm test           # 自動テスト（Vitest。shared・session・server・cli・画面〔jsdom〕・配布物が古くないこと）
pnpm typecheck && pnpm lint
pnpm build          # 画面と CLI を skills/oshiete/ にビルドする（コミットする）
pnpm test:e2e       # 実際の Chrome での確認（Playwright。先に pnpm build）
```

構成：`app/`（TypeScript のソース：React 19・Vite・Tailwind CSS 4・Zustand・zod・Hono・marked＋DOMPurify・mermaid・Vitest・Playwright・Biome）→ ビルドして `skills/oshiete/`（`oshiete.js`＝依存ごと 1 ファイルの CLI、`public/app.html`＝画面を埋め込んだ 1 つの HTML の雛形）。

## 参考にしたもの

[rikai](https://github.com/takemo101/rikai)（スキル＋ローカルサーバー＋ poll/apply のループ、質問の型）、[pi-design-deck](https://github.com/nicobailon/pi-design-deck)（案の比較・ピン付きコメント・案を足す往復）。調べた既存品：Local Form Builder・Criteria・SurveyJS・Typebot（[判断の記録](docs/decisions.md)）。

## ライセンス

MIT（[LICENSE](LICENSE)）。同梱の Mermaid は MIT（`skills/oshiete/runtime/vendor/mermaid.LICENSE`。Mermaid が内部に含む依存のライセンスは、確認していません）。

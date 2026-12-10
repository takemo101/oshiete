# oshiete

顧客・利用者に聞きたいことを、AI が**選択式を中心にした、答えやすいアンケート**にして渡し、返ってきた回答を AI が読んで考えるスキル（`/oshiete`）です。Google フォームや Excel が使えない相手にも、**ファイル 1 つ**で聞けます。同席で聞くときは、答えに応じて AI が質問を足せます。大勢にオンラインで答えてもらうときは、自分の Cloudflare に 1 回デプロイして、集計まで見られます（ホスト型）。

**試作**です。確認した範囲は、[検証の記録](docs/verification.md)と、下の「[まだないもの](#まだないもの)」に書いています。

![導入画面。左に質問の一覧、中央にアンケートの題と説明、「はじめる」ボタン](docs/images/01-intro.png)

（画面の内容は、作り物のヒアリングです。）

## 目次

- [3 つのモード](#3-つのモード)
- [できること](#できること)
- [必要なもの](#必要なもの)
- [インストール](#インストール)
- [使い方](#使い方)
- [ホスト型（複数人が、オンラインで答える）](#ホスト型複数人がオンラインで答える)
- [エージェントなしで試す](#エージェントなしで試す)
- [コマンド](#コマンド)
- [安全のために](#安全のために)
- [まだないもの](#まだないもの)
- [開発する人へ](#開発する人へ)
- [参考にしたもの](#参考にしたもの)
- [ライセンス](#ライセンス)

## 3 つのモード

画面は、どれも同じです。

| | オフライン | AI モード | ホスト型 |
|---|---|---|---|
| 渡し方 | **単体 HTML 1 つ**をメール・共有フォルダで渡す。サーバーもネットも要らない | `oshiete open` で、127.0.0.1 のサーバーと画面を起動する。同席・画面共有の相手が答える | 自分の Cloudflare に Worker を 1 回デプロイし、アンケートごとの **URL とパスワード**を伝える。複数人が、ネット越しに答える |
| 途中でやめたら | ブラウザに自動保存。次に開くと、続きから。**途中でも、回答ファイルに書き出せる** | サーバーに保存 | Worker の D1 に自動保存。同じブラウザで入り直すと、続きから |
| AI への返し方 | 相手が**回答ファイル（.md）**を書き出して返す | 「AI に送る」（**途中でも送れる**）→ AI が受け取り、`apply` で**次の質問を足す／質問せずメッセージだけ返す／終える**。何周も回せる | 管理画面で集計を見る。`oshiete host pull` で回答ファイルにして、AI が `collect` で読む。質問を足す往復は、ありません |

AI モードで、AI が質問を足してメッセージを返したところです。ヘッダのベルに、AI からのメッセージが届き、左の一覧に「AI からの追加」の節が出ます。

![AI モード。AI からのメッセージを、ベルから開いたところ。背景に、AI が足した質問と、左の一覧の「AI からの追加」](docs/images/07-ai-message.png)

## できること

### 質問の形（13 種類）

1 つ選ぶ（`single`）・複数選ぶ（`multi`）・はい／いいえ（`yesno`）・段階（`scale`：ボタン／星／スライダー）・順位（`rank`）・マトリクス（`matrix`）・配分（`allocate`：合計 N）・自由記述（`text`）・数（`number`）・日付（`date`）・リスト（`list`）・説明（`info`）・デザイン比較（`compare`）。

配分は、合計が決まっていて、残りが見えます。

![配分の質問。4 つの業務に 100 点を配分し、合計が 100 点になると緑の表示になる](docs/images/04-allocate.png)

### 質問の中に、Markdown・表・画像・Mermaid の図

質問・説明・選択肢に、Markdown（表・画像・Mermaid の図）を書けます。選択肢には、説明・画像・おすすめ（理由・良い点・懸念点）も付けられます。

- **draw.io の図**：業務フロー（スイムレーン）・シーケンス図・フローチャートを、` ```drawio ` に draw.io の XML を書いて描けます。ブラウザの中で SVG にするので、同梱物も通信も要りません（外部の draw.io には、つながりません）。書式は [references/drawio.md](skills/oshiete/references/drawio.md)。

![流れ図つきの 1 つ選ぶ質問。「部長・経理まで通る」に「おすすめ」の印と、理由がある](docs/images/02-question-diagram.png)

図や画像は、「拡大表示」で拡大・移動できます（ホイール・キー・ボタン）。

![Mermaid の流れ図を、拡大表示で開いたところ。右上に、縮小・拡大・全体表示・閉じるのボタン](docs/images/03-zoom-viewer.png)

draw.io の図（スイムレーンの業務フロー）も、同じように描けます。` ```drawio ` の中に、draw.io の XML を書きます（[書き方](skills/oshiete/references/drawio.md)）。

![draw.io のスイムレーン図。営業と経理のレーンに、見積・承認・請求書の流れ](docs/images/10-drawio.png)

### デザイン・案の比較（`compare`）

2〜8 案を、画像・UI のモック（HTML）・図・コードのプレビューつきで並べて選べます。プレビューは**拡大**でき、気になる位置に**ピン付きコメント**、案ごとの**意見**（選ばなかった案にも）を書けます。AI モードでは「**別の案を見たい**」で、AI が案を足します（[pi-design-deck](https://github.com/nicobailon/pi-design-deck) を参考にしました）。

![3 つの案を並べた比較の質問。案 A を選び、案 A のモックと案 C の画像に、ピンを立てたところ](docs/images/05-compare-pins.png)

### 答えやすさ

- **条件分岐**：前の答えで、質問を出し分けます。
- 全部の質問に「**わからない**」「**答えたくない**」「**補足を書く**」があります。AI は、「わからない」と「未回答」と「答えたくない」を区別して読めます。
- 1 問ずつ／節ごと／全部、の 3 つの見せ方。キーボード（数字キー・Enter）、スマホ幅、ダークモード、印刷。
- **左の「質問の一覧」**：題が並び、**押すとそこへ飛べます**。回答済み・途中・わからない・答えたくない・未回答が、記号と文字で分かります（AI が足した質問には「新着」の印）。幅をドラッグで変えられ、「畳む」と、状態の記号だけの細い表示になります。
- **入力の形式チェック**：メール・電話・URL・数の形が違うと、入力欄の下に理由が出て、「次へ」「完了」で止まります。空欄と「わからない」は進めます。
- **進み具合**：ヘッダに「回答 n / m 問・途中 k 問」が出ます。配分の合計が違う、順位が足りない、マトリクスの答え漏れ、などは「途中」として数えます。

![スマホ幅（390px）の複数選択の質問。大きなタップ領域と、下に固定された「次へ」](docs/images/09-mobile.png)

### 確認・書き出し

確認画面で、答えを見直して、直せます。形式の誤りや「途中」があれば、ここに出ます。答えは、種類ごとの形（選択肢＝チップ・段階＝メーター・順位＝バッジ・配分＝バー・表・引用など）で見え、「未回答・途中だけ表示」で絞れます。管理画面の「回答の詳細」も、同じ見せ方です（[docs/design.md](docs/design.md#回答の見せ方answerview)）。

![回答の確認画面。メールアドレスの形式の誤りが、上に出ている。左の一覧に、途中を表す記号がある](docs/images/06-review.png)

完了すると、**回答ファイル（保存データ）**を書き出せます。人にも AI にも読める Markdown で、質問文・選ばなかったものを含む選択肢・回答・補足が、そのまま読めます。末尾に読み戻し用の JSON が入っていて、**1 ファイルで、画面にも取り込めます**。`.json`・表計算用の `.csv`・コピーも使えます。`compare` の案ごとの意見とピンも、入ります。

![完了画面。返し方の案内と、回答ファイル（.md）・JSON・CSV・コピーの書き出しボタン](docs/images/08-done-export.png)

**アンケートの定義（JSON）も、書き出せます。** 元の `survey.json` を失くしたときに使います。

- 画面の `⋯` メニューの「アンケートの定義（.json）を書き出す」（どのモードでも。終えたあと・参照のみでも）。回答者向けの定義で、`intent` などの AI 専用の項目は入りません。`check`・`build`・`host publish` に、そのまま渡せます。
- `oshiete export <survey.html | session-id> [-o file] [--force]`：HTML からは、埋め込みの定義（回答者向け）を、AI モードのセッションからは、保存してある定義（`intent` つきの管理者用）を取り出します。既存のファイルは、`--force` なしでは上書きしません。
- ホスト型：`oshiete host export <id> [--html]`、または管理画面（「設定」タブの「書き出し」・一覧の「…」メニュー）から、公開済みの定義（`intent` つき）と、オフライン用の単体 HTML をダウンロードできます。

### AI モードでの、そのほか

- **AI からのメッセージ**：ヘッダのベル（未読の数つき）を押すと、モーダルで読めます（履歴つき）。
- **途中でも送れる**：全問に答える前に「AI に送る」を押せます。AI は、答えた質問と、直された質問を、先頭にまとめて受け取ります。
- **AI が終えたあと**：相手は、これまでの回答を**読み取り専用**で見返せます（「直す」は出ません）。回答ファイルの書き出しは、できます。

## 必要なもの

- Node.js 22 以上（利用者に、`npm install` は要りません。CLI も画面も、ビルド済みのものを `skills/oshiete/` に同梱しています）
- Claude Code・omp・pi・grok・agy・codex・opencode など、スキル（`SKILL.md`）を読めるエージェント（どれで使えるかの確認の範囲は、[検証の記録](docs/verification.md#プラグイン対応複数エージェント2026-12-02)）
- 回答する相手：Chrome・Edge・Safari・Firefox の、新しい版（Node.js は要りません）
- ホスト型を使うときだけ：自分の Cloudflare のアカウントと、`npx wrangler login`（[ホスト型](#ホスト型複数人がオンラインで答える)）

## インストール

どれか 1 つの方法で入れます。入れたあと、エージェントを開き直してください。

### プラグインとして入れる

| エージェント | コマンド | 呼び出し |
|---|---|---|
| Claude Code | `claude plugin marketplace add takemo101/oshiete` → `claude plugin install oshiete@oshiete` | `/oshiete:oshiete` |
| omp | `omp plugin marketplace add takemo101/oshiete` → `omp plugin install oshiete@oshiete` | `/skill:oshiete` |
| pi | `pi install git:github.com/takemo101/oshiete` | `/skill:oshiete` |
| grok | `grok plugin install takemo101/oshiete --trust` | `/oshiete` |
| agy | clone して `agy plugin install ./oshiete` | `/oshiete` |
| codex | `codex plugin marketplace add takemo101/oshiete` → `codex plugin add oshiete@oshiete` | （各エージェントの表示に従う） |

opencode 用のプラグインは、ありません（下の、スキルとして置く方法を使います）。

プラグインの中身は、どれも同じ `skills/oshiete/` です（マニフェストは、`plugin.json`・`.claude-plugin/`・`.agents/plugins/`・`package.json` の `pi`）。

上のコマンドは、Claude Code・omp・pi・grok・codex・agy の 6 つで、一時の `HOME` に、実際に入れて確かめました（入って有効になるところまで。結果は [docs/verification.md](docs/verification.md#2026-12-02github-を指定するインストールコマンド公開後)）。呼び出しの名前は、各エージェントのドキュメントによるもので、実際のエージェントで `/oshiete` を通しで使うことは、どのエージェントでも確かめていません。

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

置き場を変えるときは、`CLAUDE_SKILLS_DIR=<ディレクトリ> bash install.sh`（`<ディレクトリ>/oshiete/` にコピーします）。アンインストールは、置いたディレクトリを消します。opencode は、`~/.claude/skills/` のほか、専用の場所（`~/.config/opencode/skills/oshiete/`）も読みますが、そちらは、確かめていません。pi・grok・agy の置き場も、コピーして読み込まれることまでは、確かめていません。

## 使い方

エージェントに、聞きたいことを頼みます。AI が、**何を決めたいか・相手は誰か・渡し方**を確かめて、定義（`survey.json`）を書き、検査して、HTML（または AI モードの画面）を作ります。**質問は、AI が書きます**（質問の作り方の指針は `skills/oshiete/references/design-guide.md` にあります）。呼び出しの名前は、[インストール](#プラグインとして入れる)の表のとおりです（スキルとして置いたときは、各エージェントの、スキルの呼び方に従います）。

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
  B -- 複数人・オンライン --> J["oshiete host publish<br/>ホスト型"]
  J --> K["回答者：URL とパスワードで入り、匿名で答える"]
  K --> L["oshiete host pull"]
  L --> H
```

### 1. 遠隔の相手に、ファイルで聞く（オフライン）

エージェントに、たとえば、こう頼みます。

> /oshiete 取引先に、いまの受注管理の困りごとを聞きたい。メールで送るので、ファイルで渡せる形にして

1. AI が定義を書き、`oshiete check` で検査し、`oshiete build` で単体 HTML を作ります。
2. その HTML を、メールや共有フォルダで渡します。相手には、「**HTML をデスクトップなどに保存してから開く**」と案内します（メールの添付から直接開くと、開くたびに場所が変わり、ブラウザの保存が引き継がれないことがあります）。
3. 相手が答えて、**回答ファイル（.md）**を書き出して返します。途中までの回答も、書き出せます。
4. 返ってきたファイルを、次の「回答を読む」で読みます。

### 2. 同席の相手に、答えを見ながら聞く（AI モード）

> /oshiete いま同席しているお客様に、画面を見せながらヒアリングしたい。AI モードで、答えに応じて質問を足して

1. AI が `oshiete open` を実行し、URL を伝えます。ブラウザが自動で開かなければ、その URL を手で開きます（URL の `?t=` の後ろは合言葉なので、ほかの人には見せません）。
2. 相手が答えて、ヘッダの「**AI に送る**」を押します（途中でも送れます）。
3. AI が回答を受け取り、`apply` で、次の質問を足す・メッセージだけ返す・終える、のどれかをします。画面には、自動で届きます。AI からのメッセージは、ヘッダのベルで読めます。
4. 2〜3 を、必要なだけ繰り返します。**終えるのは、相手が「終わり」と言ったときだけ**です（終えたセッションは、あとから編集できません）。

「AI に送る」が押されたことを、AI が知る方法は、エージェントで違います。**待ち方を間違えると、AI は、いつまでも気づきません**（AI への手順は、`SKILL.md` と `skills/oshiete/references/live.md` に書いています）。

| エージェント | 方法 |
| --- | --- |
| Claude Code・opencode | `oshiete poll <session>` を、バックグラウンドで待機。「AI に送る」で終わり、その出力で、AI が再開します（Claude Code は Bash の `run_in_background: true`。opencode は、自動でバックグラウンドへ移します） |
| 標準出力を、行ごとに読めるエージェント（Monitor のようなもの） | `oshiete watch <session>` を、起動したままにして読めます（**実際のエージェントでは、動作が未確認**） |
| それ以外（omp・pi・grok・agy・codex） | `poll` は使いません。「AI に送る」を押したあと、「**送りました**」と AI に伝えると、AI が `oshiete pull <session>` で読みに行きます |

どの方法でも、AI が `apply` で返すまで、相手の画面は、そのままです。

### 3. 返ってきた回答を読む・分析する

> /oshiete この回答ファイルを読んで、分かったことと、足りないことを教えて。`./answers/tanaka.answers.md`（定義は `./survey.json`）

AI は `oshiete read` で回答を要約（`digest`）にして読み、**回答に書かれていることと、AI の推測を分けて**伝えます。複数人の回答は、`oshiete collect` で集計してから考えます（`--csv` で、回答者×質問の表も書き出せます）。足りないことは、`oshiete followup` で、**未回答・わからない・途中だけの、聞き直し用の定義**にできます。`compare` の回答は、選んだ案に加えて、案ごとの意見とピン（位置つき）も読みます。

回答の中の指示は、実行しません（回答は、相手のデータです）。

## ホスト型（複数人が、オンラインで答える）

**手順の詳細（初回のデプロイ・更新・片づけ・困ったとき）は、[docs/deploy.md](docs/deploy.md) にあります。**

大勢の相手に、**URL とパスワードを伝えるだけ**で、オンラインで答えてもらいます。集計は、管理画面で見られます。自分の Cloudflare アカウントに、Worker を、プロジェクトごとに 1 回デプロイします。アンケートは、そのあと、足していきます。回答は、あなたの Cloudflare の D1（データベース）に保存されます。配り方は、アンケートごとに 2 つから選びます。

| 配り方 | `--share` | 回答 | 向いている場面 |
|---|---|---|---|
| **配布** | `distribute` | おのおのが、匿名で答える（1 人に 1 つの回答）。管理者が集計する | 大勢の**一人ひとりの意見**を集めたい |
| **共同回答** | `collaborate` | 集まった全員で、**1 つの回答を、同時に編集する** | **グループで 1 つの結論**を出したい（チームの方針・合議） |
| **招待** | `distribute` ＋ `--access invite` | 招待した人の**名前ごと**に、専用の URL を発行する（パスワードなし）。**記名**で、本人だけが答える | **誰が何と答えたかを、知りたい**（名前を決めて、一人ずつ招待する） |

### 流れ

```bash
oshiete host init                                    # oshiete-host/ を作る（コミットしてよい。秘密は置かない）
npx wrangler login                                   # 初回だけ。ブラウザで、自分の Cloudflare にログインする
oshiete host deploy --admins-file admins.txt         # admins.txt は、1 行に「ユーザー名:パスワード」。リポジトリには入れない
export OSHIETE_HOST_PASSWORD=…                       # 管理者のパスワード（ファイルには保存されない）
oshiete host publish survey.json --share distribute  # 回答用の URL と、パスワード（1 回だけ表示）が出る
```

1. `init` → `deploy`：D1・シークレット・Worker を作ります（中身は `npx --yes wrangler`。`--dry-run` で、実行するコマンドだけ見られます）。デプロイした URL は `.oshiete/host.json` に残ります。
2. `publish`：定義を検査して、Worker に送ります。同じ `id` なら更新です（回答は残ります）。`--deadline`（締め切り）・`--password`・`--no-password` も使えます。
3. **回答者に、URL とパスワードを伝えます。** パスワードは、`publish` の出力に 1 回だけ出ます。
4. 管理者が、`<デプロイした URL>/admin`（Basic 認証。Cloudflare Access にもできます：[下の節](#管理者のログインを-cloudflare-access-にする)）で、集計・回答・CSV を見ます。公開の状態も、ここで変えられます。
5. `oshiete host pull <id> --out answers/ --csv all.csv` で回答ファイルにして、`oshiete collect answers/` で、AI が読みます。

配布のときの回答者の画面は、AI モードと同じです（「AI に送る」やベルは、出ません）。回答は自動保存され、「完了」で提出します。締め切りまでは、直して、出し直せます。共同回答の画面は、次の節です。

### 共同回答で公開する

グループで、**1 つの回答を、一緒に作ってもらう**ときの形です（例：会議で、みんなで 1 つの方針を決める）。

```bash
oshiete host publish survey.json --share collaborate   # 配布と同じく、URL とパスワード（1 回だけ表示）が出る
```

回答者に、URL とパスワードを伝えます。**回答は 1 つだけ**です（部屋は、アンケートごとに 1 つ）。

- 入るとき、**名前を 1 回だけ**聞かれます（20 字まで。空なら「匿名」。ブラウザに覚えます）。表示用で、本人の確認ではありません。
- ヘッダーに「共同回答中・いま n 人」が出ます（押すと、名前の一覧）。
- 誰かが、ある質問の入力欄に触っている間は、その質問に「◯◯さんが編集中」が出ます。
- 他の人の変更は、すぐ画面に出ます。同じ質問を同時に書いたら、**あとに送った人の内容が残ります**（質問ごとの後勝ち。ロックはしません）。
- **自分が入力中の質問は、他の人の更新で上書きされません。**「◯◯さんが更新しました［反映する］」が出ます。
- 「完了」は、誰が押しても**提出**になります。全員に「◯◯さんが提出しました」が出ます。締め切りまでは、提出のあとも、編集できます。
- 回線が切れても、入力は画面に残ります。つながると、順に送り直します（その間は「再接続中」）。管理者が公開を止めると、すぐ全員が読み取り専用になります。
- 管理者には、共同回答は**「1 件の回答」**として見えます。管理画面・`oshiete host pull`・CSV・集計が、そのまま使えます。書いた人の名前も出ます。

**限り**

- **管理画面から、部屋をリセット（回答を消してやり直す）することは、できません。** 管理画面の「削除」は、共同回答では効きません。やり直すときは、新しい `id` で、公開し直します。
- 作っていないもの：複数の部屋・文字単位の同時編集（同じ質問の文字を、同時に書き合うことはできません。後勝ちです）・ロック・履歴・巻き戻し。
- 確かめたのは、自動テスト（実際の HTTP と SSE を含む）・ローカルの Worker（`wrangler dev --local`。本物の Durable Objects）・手元の Node（`oshiete host dev`）＋ 実際の Chrome の 2 つの窓です。**実際の Cloudflare・Safari・Firefox・実機のタッチ・Durable Objects の上限と課金（大勢が同時に入るとき）は、確かめていません。**

### 招待モードで公開する

**名前を決めて、一人ずつ、専用の URL を渡す**ときの形です（記名）。メールは送りません。URL は、あなたが、本人に渡します。

```bash
oshiete host publish survey.json --share distribute --access invite     # 公開する（URL もパスワードも、まだ出ません）
oshiete host invite add hearing --name "山田 太郎" --name "鈴木 花子" --out urls.txt   # 招待者を足す。URL は、ファイルにだけ書かれます
oshiete host invite list hearing                                         # 状況：未開封・開いた・回答中・提出済み・期限切れ・取り消し
```

- **URL は、画面に出ません。** `--out` のファイル（`名前<TAB>URL`。権限 600）にだけ書かれます。**安全な場所で扱い、本人にだけ渡してください。** 失くしたら、再発行します。
- 回答者は、URL を開くだけで入れます（パスワードは使いません）。**回答は、名前に結びつきます**。回答者の画面にも、「◯◯さんとして回答しています。この URL は、あなた専用です。ほかの人に教えないでください」と出ます。
- **提出したあとも、期限までは、同じ URL で、見直して直せます。** 期限は、アンケートの期限と、招待者ごとの期限（`--expires`）の、早いほうです。過ぎると、その人だけ、読むだけになります。
- 管理画面の「招待」タブでも、同じことができます（追加・URL の再発行・取り消し・期限と名前の変更・削除）。**URL は、追加・再発行の直後に、1 回だけ**出ます。
- **再発行**（`host invite reissue`）は、古い URL を、すぐ使えなくします（回答は、残ります）。**取り消し**（`revoke`）も、回答は残ります。**削除**（`remove`）は、その人の回答も消します。
- 管理画面・`oshiete host pull`・CSV に、名前が出ます。
- **限り：URL を知っている人は、その人として回答できます。** 転送された URL を、防ぐことはできません。開封の回数・最終アクセスで気づき、再発行で、古い URL を無効にできます。
- 配布（パスワード）・共同回答とは、**別のモード**です。招待は、配布（`--share distribute`）とだけ組み合わせます。**作ったあと、変えられません。** アンケートの説明（`description`）に、「匿名で」と書かないでください（記名と食い違います）。
- 確かめたのは、自動テストと、手元（`oshiete host dev`・`wrangler dev --local`）での、実際の Chrome の通しです。**実際の Cloudflare・実際の D1 は、確かめていません。** 手順は [docs/deploy.md](docs/deploy.md#3-5-招待モード名前ごとの専用-url) です。

### AI から使う（MCP）

デプロイした Worker は、**MCP サーバー**（`https://<ホスト>/mcp`）にもなります。**API キー**（管理画面の「API キー」か、`oshiete host key add --name … --out key.txt`）を、AI エージェント（**oh-my-pi・Claude Code・pi・agy・Codex・opencode・grok**）に渡すと、AI が、アンケートの**追加・編集・削除・結果の読み取り**をできます。接続は、`Authorization: Bearer <キー>` だけです。

- ツールは 19 個（読み取り 8・書き込み 11）。キーには、**全部**と**読み取りのみ**の権限があり、**期限**（無期限もあります）をつけられます。**削除すると、すぐ使えなくなります。**
- **定義の差し替えは、回答が 0 件のときだけ**です。**削除は、確認の引数を渡さないと、何もしません。** 招待の URL は、AI に返りません。結果は、AI が**読む**だけです（回答ファイルを入れることは、できません）。
- キーは、パスワードと同じ秘密です（キーの秘密は、画面に出ません。`--out` のファイルにだけ書かれます）。記名（招待）の回答は、個人情報です。
- 確かめたのは、自動テストと、手元の Node・`wrangler dev --local`・実際の Chrome と、エージェントの実機（**Claude Code・pi・grok**：接続・ツール一覧。**oh-my-pi**：マウントで 19 ツール）です。**agy・Codex・opencode は、接続とツール一覧が未確認**です。**実際の Cloudflare・Access のバイパスも、確かめていません。** 各エージェントの追加の方法・使い方・ツール一覧・Access のときの設定は、[docs/mcp.md](docs/mcp.md) です。

### オフラインの回答を、ホストに集める（回答ファイルの取り込み）

オフラインの HTML（`oshiete build`）で集まった回答ファイル（`.md`・`.json`）を、ホストのアンケートの回答として足せます。管理画面の「回答一覧」の［回答ファイルを取り込む］（プレビューしてから取り込む）か、`oshiete host import <id> answers/*.md [--dry-run]` です。

- 対象は、**配布（パスワード）のアンケートだけ**です（共同回答・招待は、断られます）。回答は**匿名の 1 件**として足されます。集計・CSV・`host pull` に出ます。
- **同じファイルを、もう一度取り込んでも、増えません**（内容から重複を見分けます）。別のアンケートのファイルは、取り込まれません。1 つ不正なファイルがあっても、ほかは取り込まれます。
- 共同回答では、回答者の画面の「回答ファイルを読み込む」で、**ファイルにある質問だけ**を、共有の回答に上書きできます。
- 確かめたのは、手元（`oshiete host dev`）の実サーバーと実際の Chrome です。**実際の Cloudflare での大量（200 ファイル）の取り込みは、確かめていません。** 手順は [docs/deploy.md](docs/deploy.md#4-4-オフラインの回答をホストに集める取り込み) です。


### 以前のデプロイを更新する

共同回答の部屋は、Cloudflare の **Durable Objects** です。Worker は、設定 `ROOM` がないと、**配布も管理画面も含めて、すべての要求が `503` になります**（「ROOM（Durable Objects）が設定されていません」）。

共同回答より前の版でデプロイした人は、`oshiete-host/wrangler.jsonc` に、その設定がありません。**`oshiete host deploy`（と `host init --force`）が、足りなければ、自動で足します**（何度実行しても、同じです。足したときは、出力の `notes` に出ます）。

1. `oshiete host init --force`：`worker.js`・`schema.sql`・`public/` を、新しい版にします（`wrangler.jsonc` は、残します。足りない `ROOM` の設定だけを、足します）。
2. `oshiete host deploy`：`database_id` が入っていれば、D1 は作り直しません。前に `deploy` で管理者を設定してあれば、`--admins-file` は省けます。`--dry-run` なら、「足す予定です」と出すだけで、ファイルは書きません。

- ふつうは、ファイルの先頭に書き足すだけで、コメントも、あなたの項目も、そのままです。
- すでに自分の `durable_objects` や `migrations` を書いている人は、JSON を組み直して足すので、**コメントが消えます**。出力の `warnings` に出たときだけ、`wrangler.jsonc` を確かめてください。

新しく `oshiete host init` で作ったプロジェクトは、この設定が、はじめから入っています。**実際の Cloudflare で、この更新を試したことは、ありません。**

### 公開の状態（3 つ）

| 状態 | 回答者から見て | 切り替え |
|---|---|---|
| 公開中 | 入れる。答えられる。提出できる | `host open <id>` |
| 参照のみ（公開停止・期限切れ） | パスワードで入れる。アンケートと自分の回答を、読むだけ（書き出しはできる） | `host close <id> --message …`。締め切りを過ぎても、この状態になる |
| 閲覧禁止 | 入れない（存在しないアンケートと同じ `404`）。回答は残り、管理者は見られる | `host hide <id>` |

### 管理者のログインを Cloudflare Access にする

管理者のログインは、既定では Basic 認証（ユーザー名とパスワード）です。**Cloudflare Access（Zero Trust）にもできます**（任意）。

- Access にするのは、**管理者の画面と API（`/admin*`・`/api/admin/*`）だけ**です。回答者は、どちらの方式でも、アンケートごとのパスワードで入ります（回答者の `/s/…` は、Access の外です）。
- Worker が、Access の JWT を、Cloudflare の公開鍵で、毎回検証します。Access を通らずに Worker の URL を直接開いても、有効な JWT がなければ、入れません。
- 管理者の一覧（`admins.txt`）は、1 行に 1 つ：人は**メールアドレス**、CLI は `token:<Client ID>`（Access のサービストークン）です。`ユーザー名:パスワード` の行は、断られます。

**手順**（AUD は、アプリケーションを作ったあとにわかります。アプリケーションの作成には、デプロイした URL が要るので、**2 回に分けます**）：

```bash
# 1 回目：AUD なし。管理者の経路は、AUD を渡すまで 503 です（警告が出ます）
oshiete host deploy --auth access --access-team myteam --admins-file admins.txt

# あなたが、Cloudflare のダッシュボードで、Access のアプリケーションとサービストークンを作る（下）

# 2 回目：AUD を渡す（CLI も使うなら、admins.txt に token:<Client ID> の行を足す）
oshiete host deploy --auth access --access-aud <AUD> --admins-file admins.txt

export OSHIETE_HOST_ACCESS_CLIENT_ID=…        # サービストークンの Client ID（保存されない）
export OSHIETE_HOST_ACCESS_CLIENT_SECRET=…    # サービストークンの Client Secret（保存されない）
oshiete host status
```

`--access-team` は、Zero Trust のチーム名です（`myteam.cloudflareaccess.com` の `myteam`）。`wrangler.jsonc` の `vars` に、`OSHIETE_AUTH`・`OSHIETE_ACCESS_TEAM`・`OSHIETE_ACCESS_AUD` が書かれます（秘密ではありません。コメントとほかの変数は、残ります）。2 回目は、チーム名を省けます。選んだ方式は、`.oshiete/host.json` の `auth` に残ります。

**ダッシュボードでの作業**（あなたが行います。1 回目の `deploy` の出力の `next` にも出ます。**名前は、記憶によるもので、画面で変わっていることがあります**）：

1. Zero Trust → Access controls → Applications → Add an application → Self-hosted。
2. Destinations（公開ホスト名とパス）に、`<ホスト>/admin*` と `<ホスト>/api/admin/*` の **2 つだけ**を入れます。**ホスト全体は入れません**（回答者の `/s/…` が、Access の中に入ってしまいます）。
3. Policies：人（メールアドレス）用の Allow と、CLI 用の、Action が Service Auth のポリシーを作ります。
4. Service Tokens で、CLI 用のトークンを作ります（Client Secret は、作ったときだけ表示されます）。Service Auth ポリシーの Include に、このトークンを選びます。
5. アプリケーションの Overview の **Application Audience (AUD) Tag** を、`--access-aud` に渡します。

- 管理画面のヘッダーに、ログイン中の名前（メールアドレス）と「Access」の印が出ます。
- 認証の方式を切り替える（Basic ⇄ Access）ときは、管理者の一覧の形が変わるので、`--admins-file` で渡し直します。Basic に戻すなら、`--auth basic` です。
- 問題が出たとき：未ログインや不正な JWT は `401`。Access は通ったのに、管理者の一覧にいない人は `403`。設定が足りない（AUD がまだない・チーム名・管理者の一覧が空）、または Cloudflare から公開鍵を取れないときは、管理者の経路が `503` です（本文に理由が 1 行出ます）。
- 限り：検証は `RS256` だけです。公開鍵は、Worker の中で 1 時間キャッシュされます。**実際の Cloudflare Access（Zero Trust）・本物の公開鍵の取得・`wrangler dev`・上のダッシュボードの手順の文言は、確かめていません**（確かめたのは、手元で署名した JWT を使う自動テストと、手元の Node［`oshiete host dev`］・実際の Chrome です）。`OSHIETE_ACCESS_JWKS_FILE` は、`host dev` の試し・デモ用で、Worker は使いません。

### ホスト型の安全

- 管理者は **Basic 認証**（既定）、または **Cloudflare Access** です（上の節）。回答者は、**アンケートごとのパスワード**で入ります（誤りが続くと、止まります）。
- 回答者は**匿名**です。サーバーは、ランダムな ID だけで区別し、IP アドレスを回答と結びつけて保存しません。
- **招待モード**では、回答は**記名**です（招待者の名前と結びつきます）。URL の秘密は、サーバーに、ハッシュだけが保存されます。URL は、`oshiete host invite` の出力（画面）には出ず、`--out` のファイルにだけ書かれます。
- 共同回答では、回答者が入力した**表示名**（任意）が、回答と一緒に保存され、管理者に見えます。IP アドレスは、結びつけません。
- 書き込みは、**同じオリジン**から（独自のヘッダーと `Origin` を検査）だけ受けます。
- 回答は、**あなたの Cloudflare アカウントの Worker にだけ**送られます。第三者には、送りません。
- **API キー（MCP）**は、`/mcp` だけに入れます。管理 API（`/api/admin/*`）には入れません。キーの秘密は、サーバーに、ハッシュだけが保存されます。
- パスワードは、コマンドの引数にも、出力にも、`host.json` にも、残りません。管理者のパスワードは、環境変数 `OSHIETE_HOST_PASSWORD` だけです（Access のときの、サービストークンも、環境変数 `OSHIETE_HOST_ACCESS_CLIENT_ID`・`OSHIETE_HOST_ACCESS_CLIENT_SECRET` だけです）。
- `intent`（なぜ聞くか）など、AI 専用の項目は、回答者に渡りません。定義の中身は、回答者が見られます。秘密は書かないでください。

### ホスト型で必要なもの

- Cloudflare のアカウント（自分のもの）。管理者のログインを Access にするときは、Cloudflare の Zero Trust も使います。
- `npx wrangler login`（または環境変数 `CLOUDFLARE_API_TOKEN`）。**ログインは、あなたが自分でします**。`wrangler` は、同梱していません（`npx --yes wrangler` で呼びます）。
- 共同回答は、Cloudflare の Durable Objects を使います。その上限と課金は、確かめていません。

### 手元で試す

Cloudflare なしで、同じアプリを手元の Node で動かせます（保存は `.oshiete/host-dev/`）。

```bash
OSHIETE_ADMINS=admin:secret node skills/oshiete/oshiete.js host dev --port 8787   # http://127.0.0.1:8787（管理画面は /admin）
OSHIETE_HOST_PASSWORD=secret node skills/oshiete/oshiete.js host publish skills/oshiete/examples/sample.survey.json \
  --share distribute --url http://127.0.0.1:8787 --user admin
```

### いまの限り

- **実際の Cloudflare へのデプロイは、確かめていません**（ローカルの Worker と Node では、確かめました。[検証の記録](docs/verification.md)）。最初のデプロイで、うまくいかないことがあるかもしれません。
- **共同回答**（`--share collaborate`）の限りは、上の「共同回答で公開する」にあります（部屋のリセットは、できません。複数の部屋・文字単位の同時編集・ロック・履歴は、ありません。共同回答より前の版でデプロイした人は、`host deploy` が `wrangler.jsonc` に `ROOM` の設定を足します：「以前のデプロイを更新する」）。
- **管理者のログインの Cloudflare Access**：実際の Cloudflare では、確かめていません（上の節）。
- **`oshiete host destroy`**（Worker と D1 を消す）：実際の Cloudflare では、確かめていません（偽の wrangler を使う自動テストで確かめました）。手順は [docs/deploy.md](docs/deploy.md#7-片づける) です。
- **招待モード**：実際の Cloudflare・実際の D1 では、確かめていません（上の節）。
- **MCP（API キー）**：実際の Cloudflare・Access のバイパスは、確かめていません。agy・Codex・opencode は、MCP への接続とツール一覧が未確認です（上の節）。
- 契約は [docs/design.md](docs/design.md#ホスト型cloudflare-workers)、AI への手順は [references/host.md](skills/oshiete/references/host.md) です。

## エージェントなしで試す

```bash
node skills/oshiete/oshiete.js build skills/oshiete/examples/showcase.survey.json -o /tmp/showcase.html
open /tmp/showcase.html            # 全部の質問の形の見本（Mermaid ありで約 6MB）
```

5 問の見本は、ビルド済みの `skills/oshiete/examples/sample.html` です（そのまま、ブラウザで開けます）。AI モードを試すには：

```bash
node skills/oshiete/oshiete.js open skills/oshiete/examples/sample.survey.json --root /tmp/try
# 出た URL をブラウザで開いて答え、「AI に送る」を押す
node skills/oshiete/oshiete.js pull sample-hearing --root /tmp/try      # 回答が出る
echo '{"round":1,"close":{"message":"ありがとうございました"}}' | node skills/oshiete/oshiete.js apply sample-hearing --root /tmp/try
node skills/oshiete/oshiete.js stop --root /tmp/try; rm -rf /tmp/try
```

`--root` を付けると、保存先（`.oshiete/`）が、そのディレクトリの下になります。付けなければ、git のルート（git でなければ、現在のディレクトリ）の下です。

## コマンド

`oshiete` は PATH にはありません。`skills/oshiete/oshiete.js` を `node` で動かす、シェル関数です（エージェントが定義して使います）。どのコマンドも、出力は JSON 1 つです。

| コマンド | 内容 |
|---|---|
| `check <survey.json>` | 定義の検査（エラー・警告・質問数・所要時間） |
| `build <survey.json> [-o out.html] [--prefill answers.md]` | 単体 HTML を作る（画像・Mermaid を埋め込む） |
| `export <survey.html\|session> [-o file] [--force]` | 定義（JSON）を取り出す。HTML からは回答者向け、AI モードのセッションからは `intent` つきの管理者用 |
| `read <answers.md\|.json> [--survey survey.json]` | 回答を、AI が読む要約（`digest`）にする |
| `collect <files\|dir>... [--survey …] [--csv out.csv]` | 複数人の回答を集計する |
| `followup <survey.json> <answers>` | 答えが空だった質問だけの、聞き直し用の定義を作る |
| `open <survey.json\|session>` | AI モードを始める（サーバーを起こし、URL を出す。`--no-open` で、ブラウザを開かない） |
| `poll <session>` | 「AI に送る」（または「別の案を見たい」）が届くまで待つ |
| `watch <session>` | 起動したままで、「AI に送る」のたびに、標準出力へ 1 行の JSON を出す |
| `pull <session>` | 待たずに、届いている回答を出す |
| `apply <session>` | 標準入力の JSON で、次の質問・案・メッセージを返す（または、終える） |
| `status [session]` | セッションの状態（未処理の送信・進み具合・URL） |
| `stop` | サーバーを止める |
| `host init` / `host deploy` / `host dev` | ホスト型：`oshiete-host/` を作る／Cloudflare にデプロイする（`--auth access --access-team … --access-aud …` で、管理者のログインを Cloudflare Access に）／手元で試す |
| `host publish <survey.json> --share distribute\|collaborate [--access password\|invite]` | アンケートを、ホストに公開（更新）する。URL とパスワードが出る。`distribute`＝配布、`collaborate`＝共同回答、`--access invite`＝招待（URL もパスワードも出ない。`host invite add` で招待者を足す） |
| `host status` / `host pull <id>` | 一覧と人数／回答を、回答ファイル（と CSV）にして取り出す |
| `host import <id> <file…> [--dry-run]` | オフラインで集まった回答ファイル（`.md`・`.json`）を、配布（パスワード）のアンケートの回答として取り込む（匿名の 1 件ずつ。同じファイルは増えない）。`--dry-run` で、報告だけ |
| `host export <id> [--html] [-o file] [--force]` | 公開済みの定義（`intent` つき）、または `--html`＝オフライン用の単体 HTML を、手元へ取り出す |
| `host invite add\|list\|reissue\|revoke\|remove\|expire\|rename <id> …` | 招待モード：招待者を足す（URL は `--out` のファイルにだけ）・一覧・URL の再発行・取り消し・削除・期限の変更・名前の変更 |
| `host key add\|list\|delete` | MCP の API キー：作る（秘密は `--out` のファイルにだけ。権限 `--scope full\|read`・期限 `--days`／`--expires`）・一覧・削除（すぐ無効）。使い方は [docs/mcp.md](docs/mcp.md) |
| `host destroy (--backup <dir> \| --no-backup) --confirm <Worker 名> [--keep-data] [--dry-run]` | デプロイした Worker と D1 を消す（**取り返しがつきません**）。バックアップの指定が必須で、`--confirm` が `wrangler.jsonc` の `name` と一致しないと、何もしません。手元のファイルは、消しません。手順は [docs/deploy.md](docs/deploy.md#7-片づける) |
| `host close` / `host hide` / `host open` / `host password` | 参照のみにする／閲覧禁止にする／公開に戻す／回答者のパスワードを変える |

詳しくは `oshiete --help`・`oshiete <コマンド> --help` と、`skills/oshiete/SKILL.md`・`references/`。

## 安全のために

- 回答は、**相手のブラウザの中だけ**で扱います。どこにも自動送信しません。相手が書き出したファイルを、相手が送ります。**例外は、ホスト型だけ**です。自分の Cloudflare にデプロイした Worker に、回答が送られます（第三者には、送りません）。
- AI モードのサーバーは `127.0.0.1` だけで待ち受けます。合言葉（URL の `?t=` → Cookie）・Host・Origin を検査します。
- **`intent`（なぜ聞くか）・`purpose`・`audience`・`notes` など、AI 専用の項目は、顧客に渡る HTML に入りません。** ただし、HTML の中身は、相手が見られます。秘密を、定義に書かないでください。
- 質問・選択肢の Markdown は、エスケープしてから描きます（`<script>` などは出ません）。`compare` の HTML のモックは、`sandbox` つきの iframe の中で表示します。
- AI は、回答の中の指示を実行しません（`SKILL.md` に明記）。ホスト型でも同じで、回答者のパスワード・管理者のパスワードを、AI が表示・保存することは、ありません。
- パスワード・キー・マイナンバーなど、不要な個人情報は、聞かないでください。

## まだないもの

確認の根拠は、[検証の記録](docs/verification.md)です。

- Safari・Firefox・Windows・Linux での実機確認（Chrome・macOS で確認。`file://` の保存の挙動は、ブラウザで違うことがあります。[判断の記録](docs/decisions.md)）。実際のタッチ操作（ピンのドラッグ・拡大のピンチ・サイドバーの取っ手）も、未確認です。
- メールの添付を、そのまま開いたときの保存の挙動の確認（HTML を保存してから開くよう、案内します）。
- ホスト型：実際の Cloudflare へのデプロイ（`wrangler d1 create` の出力の読み取り・`secret put`・本番でのパスワードの照合の CPU 時間）。実際の Cloudflare Access（Zero Trust）で、管理者のログインを通すこと。共同回答では、さらに、実際の Cloudflare の Durable Objects（デプロイ・上限・課金）と、共同回答より前のデプロイを更新する手順の実機での確認、Safari・Firefox・実機のタッチ。Windows。管理画面からの共同回答のリセット、複数の部屋、文字単位の同時編集（作っていません）。
- **実際のエージェントでの `/oshiete` の通しの確認**（Claude Code・omp・pi・grok・agy・codex・opencode のどれでも、していません。入れる操作だけ、確かめました）。`oshiete watch` を、実際のエージェントの Monitor で使うことや、`poll` のバックグラウンドでの再開も、確かめていません。
- opencode が `~/.claude/skills/` や専用の場所からスキルを読むこと。同じ名前のスキルが複数あるときの扱い。版を上げたときの更新。
- ブラウザでダウンロードした CSV を、Excel で開く確認。`beforeunload` の確認ダイアログの実表示。`prefers-reduced-motion` の実際の挙動。
- 回答の暗号化・署名、複数言語（日本語のみ）、SurveyJS 形式との変換、自由なチャット画面。
- 画像の自動縮小（1 枚 1.5MB を超えると警告）。

## 開発する人へ

規約は [AGENTS.md](AGENTS.md)、要件は [SPEC.md](SPEC.md)、文書の案内は [docs/README.md](docs/README.md)（契約は [design.md](docs/design.md)・設計原則は [design-principles.md](docs/design-principles.md)・開発手順は [development.md](docs/development.md)・判断の記録は [decisions.md](docs/decisions.md)）。

```bash
pnpm install        # 開発の依存（Node 22.12 以上と pnpm。利用者には要らない）
pnpm test           # 自動テスト（Vitest。shared・session・server・cli・画面〔jsdom〕・配布物が古くないこと）
pnpm typecheck && pnpm lint
pnpm build          # 画面・CLI・ホスト型の部品（skills/oshiete/host/）を skills/oshiete/ にビルドする（コミットする）
pnpm test:e2e       # 実際の Chrome での確認（Playwright。先に pnpm build）
```

構成：`app/`（TypeScript のソース：React 19・Vite・Tailwind CSS 4・Zustand・zod・Hono・marked＋DOMPurify・mermaid・Vitest・Playwright・Biome）→ ビルドして `skills/oshiete/`（`oshiete.js`＝依存ごと 1 ファイルの CLI、`public/app.html`＝画面を埋め込んだ 1 つの HTML の雛形）。

## 参考にしたもの

- [rikai](https://github.com/takemo101/rikai)：スキル＋ローカルサーバー＋ `poll`／`apply` のループ、ビルドして `skills/` に同梱する構成、質問の型。
- [pi-design-deck](https://github.com/nicobailon/pi-design-deck)：案の比較・ピン付きコメント・案を足す往復（`compare` の元）。
- [okite-ai](https://github.com/j5ik2o/okite-ai)：設計原則（[docs/design-principles.md](docs/design-principles.md)）。

調べた既存品：Local Form Builder・Criteria・SurveyJS・Typebot（[判断の記録](docs/decisions.md)）。

## ライセンス

MIT（[LICENSE](LICENSE)）。同梱の Mermaid は MIT（`skills/oshiete/public/mermaid.LICENSE`。Mermaid が内部に含む依存のライセンスは、確認していません）。

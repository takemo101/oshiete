# ホスト型のデプロイ手順（Cloudflare）

oshiete の**ホスト型**を、自分の Cloudflare アカウントに、初めてデプロイする人のための手順です。

- 読者：エンジニア。ただし、oshiete も Cloudflare も、初めてです。
- 仕組みと契約は [design.md](design.md#ホスト型cloudflare-workers)。AI エージェントへの手順は [host.md](../skills/oshiete/references/host.md)。概要は [README](../README.md#ホスト型複数人がオンラインで答える)です。
- **実際の Cloudflare へのデプロイは、確かめていません。** 確かめた範囲は、[10 章](#10-確認した範囲としていない範囲)です。コマンドの出力の例は、手元（`host dev`）と `--dry-run` で取ったものと、コードから書いた「形」を、区別して書きます。

## 目次

- [0. 全体像と必要なもの](#0-全体像と必要なもの)
- [1. 先に手元で試す](#1-先に手元で試す)
- [2. 初回のデプロイ](#2-初回のデプロイ)
- [3. アンケートを公開する](#3-アンケートを公開する)
- [4. 管理画面で見て回収する](#4-管理画面で見て回収する)
- [5. 管理者のログインを Cloudflare Access にする](#5-管理者のログインを-cloudflare-access-にする)
- [6. 更新する](#6-更新する)
- [7. 片づける](#7-片づける)
- [8. うまくいかないとき](#8-うまくいかないとき)
- [9. 安全のチェックリスト](#9-安全のチェックリスト)
- [10. 確認した範囲と、していない範囲](#10-確認した範囲としていない範囲)

## 0. 全体像と必要なもの

大勢の相手に、**URL とパスワードを伝えるだけ**で、オンラインで答えてもらう仕組みです。自分の Cloudflare アカウントに、Worker を 1 回デプロイします。アンケートは、そのあと、足していきます。

```mermaid
flowchart LR
  subgraph PC["自分の端末"]
    CLI["oshiete CLI"]
    WR["npx wrangler"]
  end
  subgraph CF["自分の Cloudflare アカウント"]
    W["Worker"]
    A["静的アセット<br/>回答の画面・管理画面"]
    D1[("D1<br/>アンケート・回答")]
    DO[("Durable Objects<br/>共同回答の部屋")]
  end
  Admin["管理者"]
  Resp["回答者"]
  CLI -- "host init / deploy" --> WR
  WR -- "D1 作成・シークレット・デプロイ" --> W
  CLI -- "host publish / pull / status<br/>管理者 API（HTTPS）" --> W
  Admin -- "/admin" --> W
  Resp -- "/s/ID（URL とパスワード）" --> W
  W --> A
  W --> D1
  W --> DO
```

### 何が、どこにあるか

| 場所 | 中身 |
|---|---|
| 自分の端末：`oshiete-host/` | `worker.js`・`schema.sql`・`public/`（画面）・`wrangler.jsonc`・`.gitignore`。`oshiete host init` が作ります。**コミットしてかまいません。秘密は、置きません** |
| 自分の端末：`.oshiete/host.json` | 接続先の URL・管理者の認証の方式・ユーザー名・「設定済み」の目印。**コミットされません**。パスワードは、入りません |
| 自分の端末：`admins.txt` | 管理者の一覧（あなたが作ります）。**リポジトリに入れません**（[2 章](#2-初回のデプロイ)） |
| Cloudflare：Worker | アプリ本体。回答者の画面・管理者の画面と API を、1 つの Worker が受けます |
| Cloudflare：D1 | アンケートの定義・回答。回答は、ここに保存されます |
| Cloudflare：Durable Objects | **共同回答**の部屋（全員が、1 つの回答を編集している間の状態） |
| Cloudflare：Worker のシークレット | `OSHIETE_ADMINS`（管理者の一覧）・`OSHIETE_SESSION_SECRET`（回答者のクッキーの署名） |
| Cloudflare：静的アセット | 回答の画面・管理画面・Mermaid（`public/` の中身） |

回答は、**あなたの Cloudflare アカウントの Worker にだけ**送られます。第三者のサービスには、送りません。

### 必要なもの

- **Cloudflare のアカウント**（自分のもの）。管理者のログインを Cloudflare Access にするときは、Zero Trust も使います（[5 章](#5-管理者のログインを-cloudflare-access-にする)）。
- **Node.js 22 以上**。`oshiete` の CLI は、依存ごと 1 ファイルにまとまっています（`npm install` は要りません）。
- **ネットワーク**。`wrangler`（Cloudflare のコマンドラインツール）は、oshiete に同梱していません。`npx --yes wrangler` で、そのつど呼びます。
- 管理者のユーザー名とパスワード。あなたが決めます。
- 回答者に、URL とパスワードを伝える手段。

**料金と上限：** Workers・D1・Durable Objects の、無料の枠・料金・上限は、確かめていません。数字は、書きません。デプロイの前に、Cloudflare の公式の料金・上限のページで、確かめてください。

### `oshiete` コマンドについて

`oshiete` は PATH にありません。スキルに入っている `oshiete.js` を、`node` で動かします。この文書では、次のシェル関数を定義した前提で、`oshiete …` と書きます。

```bash
oshiete() { node "<スキルのディレクトリ>/oshiete.js" "$@"; }
oshiete --help
```

`<スキルのディレクトリ>` は、`SKILL.md` と `oshiete.js` があるディレクトリです（ソースからなら `skills/oshiete/`）。

出力は、どのコマンドも **JSON 1 つ**です。失敗したときは、`{"ok": false, "errors": [理由…]}` と、終了コード 1 で終わります。

プロジェクトのルートの `justfile`（`just` が要ります）に、よく使う操作が入っています。`just` だけで、一覧が出ます。ホスト型の操作（`host-deploy`・`host-publish`・`host-pull`・`host-destroy` など）は、ルートの `admins.txt`（1 行目：`ユーザー名:パスワード`。Git の対象外）の、パスワードを読みます。管理者のパスワードを、コマンドの引数・シェルの履歴に残さないためです。この文書は、`just` なしの形で書きます。

## 1. 先に手元で試す

Cloudflare を使わずに、同じアプリを、手元の Node で動かせます。まず、これで、流れをつかみます。

- 保存先は、`.oshiete/host-dev/` のファイルです。
- 管理者は、環境変数 `OSHIETE_ADMINS`（1 行に 1 人：`ユーザー名:パスワード`）で決めます。
- 共同回答の部屋は、Durable Objects ではなく、Node の中の同じ契約の実装です。

**端末 1：サーバーを起こす**

```bash
OSHIETE_ADMINS=admin:secret oshiete host dev --port 8787
```

出力（手元で取ったもの。止まるまで動き続けます）：

```json
{"ok":true,"url":"http://127.0.0.1:8787","adminUrl":"http://127.0.0.1:8787/admin","auth":"basic","user":"admin","note":"管理画面・管理者 API は Basic 認証（OSHIETE_ADMINS のユーザー名とパスワード）です。Ctrl-C で止まります","next":"OSHIETE_HOST_PASSWORD=… oshiete host publish survey.json --share distribute --url http://127.0.0.1:8787 --user admin"}
```

ポートが使われていると、`{"ok":false,"errors":["listen EADDRINUSE: address already in use 127.0.0.1:8787"]}` で終わります。`--port` で、別の番号を選びます。

**端末 2：アンケートを公開する**

```bash
export OSHIETE_HOST_PASSWORD=secret      # 管理者のパスワード（保存されません）
oshiete host publish skills/oshiete/examples/sample.survey.json --share distribute \
  --url http://127.0.0.1:8787 --user admin
```

出力（手元で取ったもの）：

```json
{
  "ok": true,
  "id": "sample-hearing",
  "share": "distribute",
  "created": true,
  "url": "http://127.0.0.1:8787/s/sample-hearing",
  "hash": "1684494dcbcb7b",
  "password": "wjvw-62an-62fw-tsvw",
  "passwordNote": "このパスワードは、今回だけ表示します。回答者に伝えてください",
  "noPassword": false,
  "questions": 5,
  "images": 0,
  "warnings": []
}
```

1. `url` をブラウザで開き、`password` を入れて、答えて、「完了」を押します。
2. `http://127.0.0.1:8787/admin` を開き（ユーザー名 `admin`・パスワード `secret`）、集計と回答を見ます。
3. `oshiete host status --url http://127.0.0.1:8787 --user admin` で、一覧と人数を見ます。

`http://` を指定できるのは、手元（`127.0.0.1`・`localhost`）だけです。Cloudflare に対しては、`https://` だけです。

試し終えたら、端末 1 で Ctrl-C です。手元の試しのデータは、`.oshiete/host-dev/` にあります。

## 2. 初回のデプロイ

流れは、`host init` → `wrangler login` → 管理者のファイル → `host deploy --dry-run` → `host deploy` です。

### 2-1. `oshiete-host/` を作る

プロジェクトのルート（git のリポジトリの直下）で実行します。

```bash
oshiete host init
```

`--name <Worker 名>` で、Worker の名前を決められます（小文字・数字・ハイフンだけ。先頭と末尾はハイフンにしない。63 文字まで）。省くと、プロジェクトのディレクトリ名から作ります。`--dir` で、置き場も変えられます（既定：`oshiete-host`）。

出力（手元で取ったもの。ディレクトリ名が `dtest` のプロジェクト）：

```json
{
  "ok": true,
  "dir": "/…/dtest/oshiete-host",
  "name": "dtest",
  "notes": [],
  "warnings": [],
  "files": ["worker.js", "schema.sql", "public/admin.css", "public/admin.html", "public/admin.js", "public/app.html", "public/mermaid.min.js", "wrangler.jsonc", ".gitignore"],
  "kept": [],
  "next": ["Cloudflare にログインする（初回だけ）: npx --yes wrangler login", "…"]
}
```

- すでにファイルがあると、上書きせずに断ります。
- `wrangler.jsonc` に、Worker の名前（`name`）と、D1 の名前（`<Worker 名>-db`）が入ります。`database_id` は、空です（`deploy` が書きます）。
- `oshiete-host/` は、コミットしてかまいません。

### 2-2. Cloudflare にログインする

**あなた自身が**、自分の端末で実行します。

```bash
npx wrangler login
```

ブラウザが開きます。Cloudflare にログインして、許可します。確かめるには、`npx wrangler whoami` です。

ブラウザを使えない環境では、環境変数 `CLOUDFLARE_API_TOKEN` でも、`wrangler` は認証できます。このトークンは、あなたが Cloudflare で作り、あなたが管理します。**oshiete は、トークンを作りません・保存しません。**

### 2-3. 管理者のファイルを作る

`admins.txt`（名前は、自由です）を作ります。1 行に 1 人、`ユーザー名:パスワード` です。

```text
admin:ここに、長くて推測されにくいパスワード
```

- `ユーザー名:sha256=<パスワードの SHA-256 の 16 進>` の形でも書けます（ファイルに、平文のパスワードを置かないとき）。
- **`admins.txt` は、リポジトリに入れません。** `.gitignore` に足します。
- 最初の行のユーザー名が、`.oshiete/host.json` の既定のユーザーになります。

### 2-4. 先に、確かめる（`--dry-run`）

```bash
oshiete host deploy --admins-file admins.txt --dry-run
```

何も実行せず、何も書きません。実行する予定のコマンドだけを出します。秘密は、伏せます。出力（手元で取ったもの）：

```json
{
  "ok": true,
  "dryRun": true,
  "cwd": "/…/dtest/oshiete-host",
  "auth": "basic",
  "commands": [
    "npx --yes wrangler d1 create dtest-db",
    "npx --yes wrangler d1 execute dtest-db --remote --file schema.sql",
    "npx --yes wrangler secret put OSHIETE_ADMINS  （値は標準入力で渡します。伏せています）",
    "npx --yes wrangler secret put OSHIETE_SESSION_SECRET  （値は標準入力で渡します。伏せています）",
    "npx --yes wrangler deploy"
  ],
  "warnings": [],
  "notes": []
}
```

### 2-5. デプロイする

```bash
oshiete host deploy --admins-file admins.txt
```

`wrangler.jsonc` のあるディレクトリ（`oshiete-host/`）で、次を、順に実行します。1 つでも失敗すると、そこで止まります（`errors` に、wrangler の終了コードと出力の末尾が出ます。秘密は、`***` に伏せます）。

| 順 | 何が起きるか |
|---|---|
| 1 | `wrangler d1 create`：D1 のデータベースを作ります。出力から `database_id` を読み取り、`wrangler.jsonc` に書きます。`database_id` が入っていれば、省きます |
| 2 | `wrangler d1 execute --remote --file schema.sql`：表を作ります（`CREATE TABLE IF NOT EXISTS` だけ。何度流しても、同じ結果です） |
| 3 | `wrangler secret put OSHIETE_ADMINS`：管理者の一覧を、Worker のシークレットにします。値は、標準入力で渡します |
| 4 | `wrangler secret put OSHIETE_SESSION_SECRET`：回答者のクッキーの署名に使う秘密です。**初回だけ**、ランダムに作ります（`.oshiete/host.json` に、設定済みの目印を残します） |
| 5 | `wrangler deploy`：Worker・静的アセット・Durable Object をデプロイします |

古い `wrangler.jsonc` に、共同回答の部屋（`ROOM`）の設定が足りなければ、`deploy` が、足します（[6 章](#6-更新する)）。足したら、出力の `notes` に出ます。

終わると、デプロイした URL（`https://….workers.dev`）を、`.oshiete/host.json` に保存します。出力の形（コードから書いた形です。**実際の Cloudflare での出力ではありません**）：

```json
{
  "ok": true,
  "dir": "/…/oshiete-host",
  "url": "https://….workers.dev",
  "auth": "basic",
  "databaseId": "<D1 の id>",
  "done": ["D1 を作る", "スキーマを適用する", "管理者を設定する", "セッションの秘密を設定する", "デプロイする"],
  "notes": [],
  "warnings": []
}
```

デプロイの出力から URL を読み取れなかったときは、`warnings` に出ます。Cloudflare の画面で URL を確かめ、以降のコマンドに `--url <URL>` を付けます（`.oshiete/host.json` の `url` にも書けます）。

最初のデプロイでは、Worker がまだない状態で、`secret put` を呼びます。**実際の Cloudflare で、これが通るかは、確かめていません。** 止まったら、`errors` を読みます（[8 章](#8-うまくいかないとき)）。

### 2-6. 動くか確かめる

```bash
export OSHIETE_HOST_PASSWORD=…      # admins.txt の、あなたの行のパスワード
oshiete host status                 # {"ok":true,"surveys":[]}（まだ、アンケートがない）
```

ブラウザで `<デプロイした URL>/admin` を開くと、Basic 認証のダイアログが出ます。`admins.txt` のユーザー名とパスワードで入ります。

## 3. アンケートを公開する

### 3-1. 配り方を選ぶ（公開のときに決める。あとから変えられない）

| 選ぶとき | `--share` | 回答 |
|---|---|---|
| 大勢の**一人ひとりの意見**を集めたい | `distribute`（配布） | おのおのが、匿名で答える（1 人に 1 つの回答）。管理者が集計する |
| **グループで 1 つの結論**を出したい | `collaborate`（共同回答） | 集まった全員で、**1 つの回答を、同時に編集する** |

迷ったら、「回答者の意見を、人数で数えたいか。1 つにまとめたいか」を考えます。数えたいなら、配布です。

### 3-2. 公開する

```bash
export OSHIETE_HOST_PASSWORD=…                       # 管理者のパスワード（保存されません）
oshiete check survey.json                            # 先に定義を検査する（publish も、同じ検査をします）
oshiete host publish survey.json --share distribute  # 配布
oshiete host publish survey.json --share collaborate # 共同回答
```

出力は、[1 章](#1-先に手元で試す)の例と同じ形です。

- **`password` は、作った直後の 1 回しか出ません。** 控えて、回答者に伝えます。失くしたら、`oshiete host password <id>` で作り直します（以前の回答者は、入り直しです）。
- 回答者に伝えるのは、`url` と `password` です。
- `--password <文字>` で、自分で決められます。`--no-password` で、パスワードなしです（URL を知っていれば、入れます）。
- `--deadline 2026-12-31T23:59:00+09:00` で、締め切りを決められます（時刻とタイムゾーンつきの ISO 8601）。過ぎると、**参照のみ**になります。`oshiete host status` は、締め切りを UTC で出します。
- 同じ `id` で、もう一度 `publish` すると、**更新**です（回答は、残ります）。回答のある定義が変わると、`409` で断ります。上書きしてよいときだけ、`--force` を付けます。
- `share` は、作ったあと変えられません（変えようとすると `409`）。変えるなら、新しい `id` で作り直します。
- **定義の中身は、回答者が見られます。** `intent` など AI 専用の項目は、取り除かれます。秘密を、定義に書かないでください。

### 3-3. 回答者の画面

- 回答者は、URL を開き、パスワードを入れます（配布・共同回答）。回答は**匿名**です。招待モードは、パスワードではなく、専用の URL で入り、**記名**です（[3-5](#3-5-招待モード名前ごとの専用-url)）。
- 回答は自動で保存され、「完了」で提出します。締め切りまでは、直して、出し直せます。
- **共同回答**：入るとき、名前を 1 回聞かれます（20 字まで。空なら「匿名」。表示用です）。ヘッダーに「共同回答中・いま n 人」が出ます。誰かが入力中の質問に、「◯◯さんが編集中」が出ます。**同じ質問を同時に書くと、あとに送った人の内容が残ります。** 「完了」は、誰が押しても提出です。

### 3-4. 公開の状態（3 つ。いつでも切り替えられる）

| 状態 | 回答者から見て | コマンド |
|---|---|---|
| 公開中 | 入れる。答えられる。提出できる | `oshiete host open <id> [--deadline <ISO>\|none]` |
| 参照のみ（公開停止・期限切れ） | パスワードで入れる。アンケートと自分の回答を、読むだけ | `oshiete host close <id> [--message …]`。締め切りを過ぎても、この状態になります |
| 閲覧禁止 | 入れない（存在しないアンケートと同じ `404`）。回答は残り、管理者は見られる | `oshiete host hide <id>` |

### 3-5. 招待モード（名前ごとの専用 URL）

**名前を決めて、一人ずつ、専用の URL を渡す**ときの形です。**記名**（回答は、招待者の名前に結びつきます）で、パスワードは使いません。メールは送りません。URL は、あなたが、本人に渡します。配布・共同回答とは、**別のモード**です（`--share distribute` とだけ組み合わせます。作ったあと、変えられません）。

**流れ：公開 → 追加 → URL をファイルで受け取る → 本人に渡す → 状況の確認 → 再発行・取り消し**

1. **公開します。** `--access invite` を付けます。パスワードは使いません（`--password`・`--no-password` は、エラーです）。

   ```bash
   oshiete host publish survey.json --share distribute --access invite
   ```

   出力（手元で取ったもの）。`url` も `password` も、出ません。

   ```json
   {
     "ok": true, "id": "sample-hearing", "share": "distribute", "access": "invite", "created": true,
     "hash": "1684494dcbcb7b", "questions": 5, "images": 0, "warnings": [],
     "next": ["招待者を追加する: oshiete host invite add sample-hearing --name <名前> --out urls.txt（URL は、画面に出さず、このファイルにだけ書きます）"]
   }
   ```

2. **招待者を足します。** URL は、**画面に出ません**。`--out` のファイルにだけ、書かれます（`名前<TAB>URL`。権限 600。`--out` は必須。既存のファイルは、`--force` なしでは上書きしません）。

   ```bash
   oshiete host invite add sample-hearing --name "山田 太郎" --name "鈴木 花子" --out urls.txt
   oshiete host invite add sample-hearing --names-file names.txt --expires 2026-12-31T23:59:00+09:00 --out urls2.txt   # 名前の一覧（1 行に 1 人）。招待者ごとの期限つき
   ```

   出力（手元で取ったもの。URL を含みません）：

   ```json
   {
     "ok": true, "id": "sample-hearing", "count": 2, "out": "/…/urls.txt",
     "names": ["山田 太郎", "鈴木 花子"],
     "note": "URL は、--out のファイルにだけ書きました（権限 600）。安全な場所で扱い、本人にだけ渡してください"
   }
   ```

   - 名前は、1〜60 文字で、アンケートの中で一意です。1 回に 200 人まで、1 アンケートに 1000 人までです。
   - **名前が重複すると、1 人も作らずに断ります**（本文の中でも、すでにいる人との間でも）。
   - `urls.txt` は、リポジトリに入れません（`.gitignore` に足します）。

3. **URL を、本人にだけ渡します。** `urls.txt` を開いて、名前ごとの URL を、あなたが、本人に送ります。
4. **状況を確かめます。**

   ```bash
   oshiete host invite list sample-hearing
   ```

   名前・状態・開封の回数・最終アクセス・提出日時・期限が出ます（URL は、出ません）。状態は、`unopened`（未開封）・`opened`（開いた）・`answering`（回答中）・`submitted`（提出済み）・`expired`（期限切れ）・`revoked`（取り消し）です。管理画面の「招待」タブでも、見られます。
5. **再発行・取り消し・そのほか。**

   | したいこと | コマンド | 回答 |
   |---|---|---|
   | URL を作り直す（紛失・転送された疑い） | `oshiete host invite reissue <id> "<名前>" --out new.txt` | 残ります。古い URL は、すぐ使えなくなります |
   | URL を無効にする | `oshiete host invite revoke <id> "<名前>"` | 残ります。その URL を開くと、「取り消されました」の `403` です |
   | 招待者を消す | `oshiete host invite remove <id> "<名前>"` | **その人の回答も、消えます** |
   | 期限を変える・なくす | `oshiete host invite expire <id> "<名前>" (--at <ISO> \| --clear)` | 残ります。`--clear` は、アンケートの期限に従います |
   | 名前を直す | `oshiete host invite rename <id> "<名前>" --to "<新しい名前>"` | 残ります |

**回答者の動き：** 回答者は、URL を開くだけで入れます。有効なら、`303` で、token の無い URL（`/s/<id>`）へ移ります（アドレスバー・履歴に、URL の秘密が残りません）。回答者の画面に、「◯◯さんとして回答しています。この URL は、あなた専用です。ほかの人に教えないでください。回答は、お名前と結びついて記録されます」と出ます。**提出したあとも、期限までは、同じ URL で、見直して直せます。** 期限は、アンケートの期限と、招待者の期限の、早いほうです。過ぎると、その人だけ、読むだけになります。リンクなしで `/s/<id>` を開くと、案内のページ（「招待されたリンクから開いてください」）が出ます。

**回答の回収：** 管理画面・`oshiete host pull`（回答ファイルの先頭に `名前: …`。ファイル名は `inv_….md`）・CSV（`名前` の列）に、名前が出ます。**アンケートの説明に、「匿名で」と書かないでください**（記名と食い違います）。

**限り：URL を知っている人は、その人として回答できます。** 転送された URL を、防ぐことはできません。開封の回数・最終アクセスで気づき、`reissue` で、古い URL を無効にできます。

**更新するとき：** 招待より前にデプロイした人は、[6 章](#6-更新する)の手順（`oshiete host init --force` → `oshiete host deploy`）で更新します。`schema.sql` は、**新しい表（`survey_access`・`invites`）を足すだけ**で、既存の表を変えません。**既存の回答は、消えません**（ファイルの中身で確認。実際の Cloudflare では、未確認）。

**確かめた範囲：** 自動テストと、手元（`oshiete host dev`・`wrangler dev --local`）での、実際の Chrome の通し（公開 → 追加 → URL を開く〔`303`〕→ 回答・提出・再開 → 再発行で古い URL が `404` → 取り消し〔`403`〕→ 期限切れで読むだけ → 管理画面の一覧・URL の 1 回表示・CSV の名前・`pull` の名前）。上の出力の例は、手元で取りました。**実際の Cloudflare・実際の D1（`UNIQUE` 制約の挙動）・Cloudflare Access との組み合わせは、確かめていません。**

## 4. 管理画面で見て回収する

### 4-1. 管理画面

`<デプロイした URL>/admin` です。アンケートの一覧・公開・状態の切り替え・パスワードの変更・集計・回答の一覧と削除・CSV のダウンロード・定義と HTML の書き出しができます。

### 4-2. 回答を取り出す（CLI）

```bash
oshiete host pull <id> --out answers/ --csv all.csv
oshiete collect answers/ --survey survey.json
```

出力：`{"ok","id","out","count","submitted","partial","files":[…],"csv"}`。

- 回答者ごとに、`answers/<rid>.md`（回答ファイル）ができます。`rid` は、回答者を区別する符号だけです（匿名）。
- `--out` を省くと、`.oshiete/host-answers/<id>/` に書きます（コミットされません）。
- 以前に書いたファイルは、消えません。回答を削除したときは、手で消します。
- **共同回答**は、全員で書いた 1 件（`answers/room.md`）です。`collect` では 1 人分になり、人数・割合の集計にはなりません。
- `collect` の読み方は、[analysis.md](../skills/oshiete/references/analysis.md) です。

### 4-3. 公開済みの定義を取り出す（`export`）

元の `survey.json` を失くしたときなどに使います。

```bash
oshiete host export <id> -o hearing.survey.json   # 定義（JSON）。intent つき（管理者用）
oshiete host export <id> --html -o hearing.html   # オフライン用の単体 HTML（intent を含まない）
```

- 既存のファイルは、`--force` なしでは上書きしません。
- JSON は `intent` つきです。**回答者・顧客には、そのまま渡しません。**
- 管理画面の「設定」タブの「書き出し」からも、取り出せます。

### 4-4. オフラインの回答を、ホストに集める（取り込み）

オフラインの HTML（`oshiete build`）を、メールなどで配って集まった回答ファイル（`.md`・`.json`）を、ホストのアンケートの回答に足せます。**同じ `id` のアンケートを、ホストにも公開しておきます**（配布・パスワード）。

```bash
oshiete host import <id> answers/*.md --dry-run   # 先に、報告だけを見る（何も書かない）
oshiete host import <id> answers/*.md             # 取り込む
```

出力（手元で取ったもの。取り込める 2・取り込めない 2 のとき、`--dry-run`。ファイルの一覧は省略）：

```json
{
  "ok": true, "id": "sample-hearing", "dryRun": true,
  "imported": 2, "duplicates": 0,
  "skipped": [
    { "path": "answers/memo.txt", "reason": ".md と .json の回答ファイルだけを取り込めます" },
    { "path": "answers/other.json", "reason": "別のアンケートの回答ファイルです" }
  ],
  "warnings": [], "files": [ … ]
}
```

- **管理画面でも**：アンケートの「回答一覧」タブの［回答ファイルを取り込む］で、ファイルを選ぶと、プレビュー（取り込む／重複／取り込めない〔理由〕）が出ます。［取り込む］で確定します。
- **匿名の 1 件ずつ**として足されます。一覧の `rid` は `imp_…` で、「取り込み」の印が付きます。集計・CSV・`host pull` に、ほかの回答と同じように出ます。取り消すには、回答の一覧から、1 件ずつ削除します。
- **重複**：同じファイル（改行・前後の空白の違いは、同じとみなします）を、もう一度取り込んでも、増えません（`duplicates` に数えます）。内容が少しでも違えば、別の回答です。
- **取り込まれないもの**：別のアンケートのファイル・回答が 1 件もない（定義に合わない）ファイル・`.md` と `.json` 以外・1MB を超えるファイルは、`skipped` に理由が出ます。**1 つ不正でも、ほかは取り込まれます。** アンケートの内容が、回答のあとで変わっているときは、合う回答だけを取り込み、`warnings` に出ます。
- **上限**：1 回に 200 ファイル・1 ファイル 1MB・本文の合計 16MB です（CLI は、分けて送ります）。D1 への書き込みは、1 回にまとめます。
- **対象外**：共同回答（`collaborate`）と、招待（`access: invite`）のアンケートは、`409`（`import-unsupported`）で断られます。招待は、回答が名前に結びつくためです。共同回答は、回答者の画面の「回答ファイルを読み込む」で、ファイルにある質問だけを、共有の回答に上書きできます。
- **MCP からは、取り込めません**（AI は、結果を読むだけです）。
- 回答ファイルは、個人の回答です。扱いは、あなたの組織のルールと、法令に従ってください。
- **未確認：** 実際の Cloudflare での 200 ファイルの取り込み・D1 の 1 回の `batch` に載るサイズ（1 ファイル 1MB × 200 件に近い量）・Safari・Firefox。


## 5. 管理者のログインを Cloudflare Access にする

任意です。Basic の代わりに、管理者のログインを **Cloudflare Access**（Zero Trust）にできます。

- Access にするのは、**管理者の画面と API（`/admin*`・`/api/admin/*`）だけ**です。回答者は、どちらの方式でも、アンケートごとのパスワードです（`/s/…` は、Access の外です）。
- Worker が、Access の JWT を、毎回、Cloudflare の公開鍵で検証します。
- 管理者の一覧（`admins.txt`）は、1 行に 1 つです。人は**メールアドレス**、CLI は **`token:<Client ID>`**（Access のサービストークン）です。`ユーザー名:パスワード` の行は、断られます。

**未確認：** 実際の Cloudflare Access・本物の公開鍵の取得・下のダッシュボードの手順の文言は、確かめていません。ダッシュボードの名前は、記憶による記述で、変わっていることがあります。

AUD は、Access のアプリケーションを作ったあとでないと、わかりません。アプリケーションを作るには、デプロイした URL が要ります。そこで、**2 回に分けて**デプロイします。

### 5-1. 1 回目（AUD なし）

1. Zero Trust の**チーム名**（`myteam.cloudflareaccess.com` の `myteam`）を確かめます。
2. `admins.txt` を、メールアドレスの行にします（1 行に 1 つ）。

   ```text
   you@example.com
   ```

3. 実行します。

   ```bash
   oshiete host deploy --auth access --access-team myteam --admins-file admins.txt --dry-run   # 確かめる
   oshiete host deploy --auth access --access-team myteam --admins-file admins.txt
   ```

   `wrangler.jsonc` の `vars` に、`OSHIETE_AUTH`・`OSHIETE_ACCESS_TEAM` が書かれます（秘密ではありません）。AUD がまだないので、`warnings` に出ます。**管理者の経路は、AUD を渡すまで `503` です。** 出力の `url` と `next`（Access のアプリケーションの作り方）を、控えます。

### 5-2. ダッシュボードの作業（あなたが行う）

1. Zero Trust → Access controls → Applications → Add an application → Self-hosted。
2. Destinations（公開ホスト名とパス）に、`<ホスト>/admin*` と `<ホスト>/api/admin/*` の **2 つだけ**を入れます。**ホスト全体は入れません**（回答者の `/s/…` が、Access の中に入ってしまいます）。
3. Policies：人（メールアドレス）用の **Allow** と、CLI 用の、Action が **Service Auth** のポリシーを作ります。
4. Service Tokens で、CLI 用のトークンを作ります。**Client Secret は、作ったときだけ表示されます。** Service Auth ポリシーの Include に、このトークンを選びます。
5. アプリケーションの Overview の **Application Audience (AUD) Tag**（16 進の 32〜64 文字）を、控えます。AUD は、秘密ではありません。
6. **MCP（`/mcp`）を使うなら、`/mcp` は、Access の対象外（バイパス）にします。** `/mcp` は、Access ではなく、Worker の API キー（`oshiete host key add`）で認証します。上の 2 のとおり、Destinations を `/admin*` と `/api/admin/*` の 2 つだけにしていれば、`/mcp` は、何もしなくても、対象外です。ホスト全体を Access にしてしまった場合は、`/mcp` が止められます（手順は [mcp.md の 7 章](mcp.md#7-cloudflare-access-のとき)。実際の Access では、未確認）。

### 5-3. 2 回目（AUD を渡す）

`admins.txt` に、CLI 用の `token:<Client ID>` の行を足します（人は、メールアドレスのままです）。

```bash
oshiete host deploy --auth access --access-aud <AUD> --admins-file admins.txt
```

チーム名は、`vars` にあるので、省けます。管理者の一覧を変えないなら、`--admins-file` も省けます。方式は、`.oshiete/host.json` の `auth` に残ります。

### 5-4. CLI を使えるようにする

**あなた自身が**、自分の端末で `export` します（保存されません。コマンドの引数・ファイルには、書きません）。

```bash
export OSHIETE_HOST_ACCESS_CLIENT_ID=…        # サービストークンの Client ID
export OSHIETE_HOST_ACCESS_CLIENT_SECRET=…    # サービストークンの Client Secret
oshiete host status                           # OSHIETE_HOST_PASSWORD は、要りません
```

人は、`<URL>/admin` をブラウザで開きます。Access のログインのあと、管理画面のヘッダーに、メールアドレスと「Access」の印が出ます。

### 5-5. Basic に戻す・切り替える

方式を切り替えると、管理者の一覧の形が変わります。**一覧を、渡し直します。**

```bash
oshiete host deploy --auth basic --admins-file admins.txt   # admins.txt は、1 行に ユーザー名:パスワード
```

## 6. 更新する

oshiete の新しい版に上げたときの手順です。共同回答より前の版でデプロイした Worker も、同じ手順です。

### 6-1. 手順

1. **バックアップ**：`oshiete host pull <id> --out backup/<id>/ --csv backup/<id>.csv`（アンケートごと）。
2. スキルを、新しい版にします（入れ方は [README](../README.md#インストール)）。
3. プロジェクトのルートで、`oshiete-host/` を新しくします。

   ```bash
   oshiete host init --force
   ```

   `worker.js`・`schema.sql`・`public/` を、新しい版にします。**`wrangler.jsonc`・`.gitignore` は、残します**（あなたの設定を、消さないため）。
4. 確かめて、デプロイします。

   ```bash
   oshiete host deploy --dry-run
   oshiete host deploy
   ```

   `database_id` が入っていれば、D1 は作り直しません。以前に管理者を設定していれば、`--admins-file` は省けます（`.oshiete/host.json` の目印を使います）。

### 6-2. `ROOM`（Durable Objects）の自動追加

共同回答の部屋は、Durable Object です。Worker は、バインディング `ROOM` がないと、**配布も管理画面も含めて、すべての要求に `503`** を返します。

共同回答より前に作った `wrangler.jsonc` には、その設定がありません。**`host deploy` と `host init --force` が、足りなければ、自動で足します**（あれば、何も変えません）。

- 足すのは、`durable_objects`（`ROOM` → `RoomDurableObject`）と、`migrations`（`new_sqlite_classes: ["RoomDurableObject"]`）です。足したら、出力の `notes` に出ます。`--dry-run` は、「足す予定です」と出すだけで、ファイルは書きません。
- ふつうは、ファイルの先頭に書き足します。コメントも、あなたの項目も、そのままです。
- すでに自分の `durable_objects` や `migrations` を書いている人は、JSON を組み直すので、**コメントが消えます**。`warnings` に出たときだけ、`wrangler.jsonc` を確かめてください。

### 6-3. 回答が消えない理由（確かめられる範囲）

- 回答は、D1 の表（`surveys`・`responses`）にあります。`schema.sql` は、`CREATE TABLE IF NOT EXISTS` だけで、既存の表を消しません（ファイルの中身で確認）。
- 招待モード・API キー（MCP）の新しい表（`survey_access`・`invites`・`api_keys`）は、`schema.sql` に**足されるだけ**で、既存の表は変わりません（ファイルの中身で確認。実際の Cloudflare では、未確認）。
- `deploy` は、`database_id` が入っていれば、D1 を作り直しません（コードで確認）。
- シークレットは、`.oshiete/host.json` に「設定済み」の目印があれば、設定し直しません（コードで確認）。
- **`.oshiete/host.json` を失くした状態で `deploy` すると、`OSHIETE_SESSION_SECRET` を作り直します**（コードで確認）。回答者のクッキーの署名が変わるので、回答者は、パスワードで入り直しになります。入り直した回答者が、以前の自分の回答に戻れるかは、確かめていません。`.oshiete/host.json` は、消さないでください。

**未確認：** 実際の Cloudflare で、更新を試したことは、ありません。Durable Objects の状態が、更新で保たれるかも、実際には確かめていません。**更新の前に、`pull` で、バックアップを取ってください。**

## 7. 片づける

**未確認：** `oshiete host destroy` の動き（バックアップ・確認・途中で失敗したときの再実行）は、偽の wrangler を使う自動テストで確かめました。**実際の Cloudflare では、実行していません。** 7-2 の `--dry-run` の出力の例は、一時ディレクトリで実際に動かして取りました。

### 7-1. アンケートを 1 つ消す

1. 先に、`oshiete host pull <id>` で、回答を取っておきます。
2. 管理画面で、そのアンケートを開き、「設定」タブの「削除」→「このアンケートを削除…」を選びます。
3. アンケートの `id` を打って、「削除する」を押します。

**回答も、すべて消えます。元に戻せません。** CLI には、削除のコマンドは、ありません。回答者を入れないだけなら、`oshiete host close <id>`（参照のみ）か、`oshiete host hide <id>`（閲覧禁止）です。回答は、残ります。

### 7-2. ホスト型を、全部やめる（`host destroy`）

Worker と D1 を消します。**取り返しがつきません。** 次を満たさないと、何も実行しません。

- **`--confirm <Worker 名>`**：`wrangler.jsonc` の `name` と一致しないと、何もしません（`--dry-run` では、省けます）。
- **`--backup <dir>` か `--no-backup`**：どちらかが必須です（`--dry-run` でも）。
- `--backup <dir>` は、全アンケートを、`<dir>/<id>/`（`<rid>.md`・`definition.survey.json`・`table.csv`）に書き出してから、消します。**1 つでも失敗したら、何も消しません。**

**手順**

1. **消す対象を確かめます**（何も実行せず、接続もしません）。

   ```bash
   oshiete host destroy --backup backup/ --dry-run
   ```

   出力（一時ディレクトリで、実際に動かして取ったもの。Worker の名前は `dd`）：

   ```json
   {
     "ok": true,
     "dryRun": true,
     "worker": "dd",
     "d1": "dd-db",
     "cwd": "/…/oshiete-host",
     "backup": { "dir": "/…/backup", "surveys": [] },
     "commands": ["npx --yes wrangler delete dd --force", "npx --yes wrangler d1 delete dd-db -y"],
     "done": [],
     "remaining": ["Worker「dd」を消す", "D1「dd-db」を消す"],
     "warnings": ["--dry-run なので、バックアップは取っていません（実行では、全アンケートを /…/backup/<id>/ に書き出してから消します）"],
     "next": []
   }
   ```

2. **本番です。** 管理者の認証は、ほかの `host` コマンドと同じです（環境変数 `OSHIETE_HOST_PASSWORD`。Access なら、サービストークンの環境変数）。Worker の名前は、自分で打ちます。

   ```bash
   export OSHIETE_HOST_PASSWORD=…
   oshiete host destroy --backup backup/ --confirm <Worker 名>
   ```

   `just` なら、`just host-destroy <Worker 名>` です（`backups/` に書き出してから消します）。

   順に、次が起きます。

   | 順 | 何が起きるか |
   |---|---|
   | 1 | バックアップ：全アンケートを、`backup/<id>/` に書き出します。失敗したら、**ここで止まります**（Worker も D1 も、そのままです） |
   | 2 | `wrangler delete <名前> --force`：Worker を消します |
   | 3 | `wrangler d1 delete <D1 名> -y`：D1 を消します。**回答も、消えます**。`--keep-data` を付けると、D1 は残します |
   | 4 | `.oshiete/host.json` から、`url`・`adminsSet`・`sessionSecretSet` を消します（`user`・`auth` は、残します） |

   成功したときの出力の形（コードから書いた形です。**実際の Cloudflare での出力ではありません**）：

   ```json
   {
     "ok": true,
     "dryRun": false,
     "worker": "<Worker 名>",
     "d1": "<D1 名>",
     "backup": { "dir": "/…/backup", "surveys": [{ "id": "<id>", "respondents": 3 }] },
     "done": ["Worker「<Worker 名>」を消す", "D1「<D1 名>」を消す"],
     "remaining": [],
     "warnings": [],
     "next": ["…（手で行うこと）"]
   }
   ```

3. **`next` に出る後片づけを、手で行います。**
   - Access を使っていたなら、Zero Trust のダッシュボードで、アプリケーションとサービストークンを消します（このコマンドは、消しません）。
   - Durable Objects・シークレット・カスタムドメインが、Cloudflare に残っていないかを、ダッシュボードで確かめます（確かめていません）。
   - 手元の `oshiete-host/`・`admins.txt`・バックアップは、**消されません**。いらなければ、手で消します。
   - D1 を消したあと、もう一度デプロイするときは、`oshiete-host/wrangler.jsonc` の `"database_id"` を、空 `""` に戻します（消した D1 の id が、残っているためです）。

**途中で失敗したとき：** `errors` に、止まった手順と wrangler の出力の末尾が出ます。`done` に、済んだ手順が、`remaining` に、残りが出ます。原因を直して、**同じコマンドを、もう一度実行します**（済んだ手順は、飛ばされます）。「すでに無い」ものは、wrangler のエラー文（`does not exist`・`not found`・`Couldn't find`・コード 10007・7404）で見分けて、済みとして飛ばし、`warnings` に出します。文言に頼った判断なので、`warnings` が出たら、ダッシュボードで確かめます。

**`--no-backup` は、回答が要らないと確かめたときだけ使います。** Worker がすでに壊れていて、バックアップを取れないときも、回答を失ってよいと決めたうえで、使います。

**`--keep-data`：** Worker だけ消し、D1（回答）を残します。いらなくなったら、`npx wrangler d1 delete <D1 名>` です。

**`host destroy` が使えないとき**（手で消す場合）：`oshiete-host/` で、`npx wrangler delete <Worker 名> --force` と、`npx wrangler d1 delete <D1 名> -y` を実行します。名前は、`wrangler.jsonc` の `name` と `database_name`（`<Worker 名>-db`）です。**先に、`oshiete host pull` で、回答を取っておきます。** 実行していません（未確認）。

## 8. うまくいかないとき

出力の `errors` を、まず読みます。

| 出たもの | 原因と対処 |
|---|---|
| `管理者の認証に失敗しました。…`（`401`。Basic） | ユーザー名（`--user`、または `.oshiete/host.json`）か、環境変数 `OSHIETE_HOST_PASSWORD` が違います |
| `リクエストが多すぎます`（`429`） | Basic で、認証に失敗しすぎました（IP ごとに、10 分で 20 回）。しばらく待ちます。回答者の側は、パスワードの誤りが、10 分で 5 回までです |
| `公開できません。…`（`409`） | 回答のある定義を変えようとしたか、`share` を変えようとしました。上書きしてよいときだけ、`--force` です。`share` は、新しい `id` で作り直します |
| `ホストの URL がありません` | `deploy` の前か、`.oshiete/host.json` がありません。`--url <URL>` を付けます |
| `管理者の一覧がありません` | `--admins-file`（か環境変数 `OSHIETE_ADMINS`）で渡します |
| `deploy` が、wrangler の手順で止まる | `npx wrangler login` 済みか（または `CLOUDFLARE_API_TOKEN`）を確かめます。`errors` に、止まった手順と終了コードが出ます。`done` に、済んだ手順が出ます。直したあと、もう一度 `deploy` します |
| `D1 は作られましたが、出力から database_id を読み取れませんでした。…` | `npx wrangler d1 info <名前>` で id を調べ、`wrangler.jsonc` の `"database_id"` に書いて、もう一度 `deploy` します |
| すべての要求が `503`（`oshiete: ROOM（Durable Objects）が設定されていません。…`） | `wrangler.jsonc` に `ROOM` がありません。`oshiete host init --force` → `oshiete host deploy` です（[6 章](#6-更新する)）。`wrangler deploy` を、直接実行していないか、確かめます |
| すべての要求が `503`（`oshiete: OSHIETE_SESSION_SECRET が設定されていません。…`） | シークレットがありません。`oshiete host deploy` を、やり直します |
| 回答者が `404` | URL の `id` の誤り、またはそのアンケートが閲覧禁止です（`oshiete host status`） |
| `listen EADDRINUSE: …`（`host dev`） | ポートが使われています。`--port` で、別の番号を選びます |
| `export` が、既存のファイルで断る | 元の定義を失わないために、上書きしません。別の `-o` か、`--force` です |
| Access の `401`・`403`・`3xx`・管理者の経路の `503` | [host.md の「うまくいかないとき」](../skills/oshiete/references/host.md#6-うまくいかないとき)に、Access の項目があります（サービストークン・管理者の一覧・AUD・チーム名） |
| `--confirm が、wrangler.jsonc の name と一致しません。…`（`host destroy`） | 何も実行していません。消す Worker の名前を、確かめて、打ち直します |
| `バックアップの指定が必要です。…`（`host destroy`） | `--backup <dir>` か `--no-backup` を付けます（`--dry-run` でも、必要です） |
| `バックアップに失敗したので、何も消していません。…`（`host destroy`） | 接続・認証（`OSHIETE_HOST_PASSWORD`・`--url`）か、Worker が動いていないことが、原因です。直して、やり直します。回答を失ってよいときだけ、`--no-backup` です |
| `wrangler の「…」に失敗しました。…`（`host destroy`） | `done`・`remaining` を見ます。原因を直して、同じコマンドを、もう一度実行します（[7 章](#7-片づける)） |
| 消したあとの再デプロイで、D1 が見つからない | `wrangler.jsonc` の `"database_id"` に、消した D1 の id が残っています。空 `""` に戻して、`oshiete host deploy` です |
| 招待の URL が `404`（「このリンクは使えません」） | 知らない URL・形が不正・別のアンケートの URL、または**再発行で古くなった URL**です。取り消しかどうかは、区別されません（同じ `404`）。`oshiete host invite list <id>` で状態を見て、必要なら、`reissue` で、新しい URL を作ります |
| 招待の URL が `403`（「取り消されました」） | その招待者が、`revoke` されています。もう一度招待するなら、`reissue` です（取り消しが外れます） |
| 招待の URL が `429` | URL の失敗が、多すぎます（IP ごとに、10 分で 5 回まで）。しばらく待ちます |
| 回答者が、案内のページ（「招待されたリンクから開いてください」）を見る | リンクなしで `/s/<id>` を開いています。招待の URL（`/s/<id>/i/<token>`）から、開いてもらいます。取り消し・再発行のあとの、古いクッキーでも、同じです |
| `host invite add`：`--out <file> が必要です`／既存のファイルで断る | `--out` を付けます。既存のファイルは、別の名前にするか、`--force` です |
| `host invite add`：`招待者の名前が、重複しています。1 人も作っていません` | 重複した名前が、出力に出ます。名前を直して、やり直します（1 人も作られていません） |
| `--access invite では、パスワードは使いません` | 招待では、`--password`・`--no-password` を付けません |
| MCP（`/mcp`）が `401` | API キーが、ない・形が違う・知らない・期限切れ・削除済みです（区別されません）。`oshiete host key list` で、状態を確かめます。Access のデプロイでは、`/mcp` を Access の対象外にします（[mcp.md](mcp.md#7-cloudflare-access-のとき)） |
| MCP（`/mcp`）が `403`・`405`・`429` | `403`：`Origin` が同じオリジンではない（CLI から呼ぶ）。`405`：`POST` だけ。`429`：キーごとに 1 分 120 回、認証の失敗は接続元ごとに 10 分 20 回を超えた（しばらく待つ）。詳しくは [mcp.md の 8 章](mcp.md#8-うまくいかないとき) |
| MCP のツールが `isError`（`read-only-key`・`has-responses`・`confirm-mismatch`） | `read` のキーで書き込んだ／回答があるので、定義を差し替えられない／削除の確認の引数が違う（何も消えていない）。[mcp.md の 8 章](mcp.md#8-うまくいかないとき) |

## 9. 安全のチェックリスト

- [ ] `admins.txt` を、リポジトリに入れていない（`.gitignore` に足した）。
- [ ] `.oshiete/` を、コミットしていない（`.oshiete/.gitignore` が、`*` を入れています）。
- [ ] 管理者のパスワードを、環境変数 `OSHIETE_HOST_PASSWORD` だけで渡した。コマンドの引数・ファイル・チャット・Issue に、書いていない。
- [ ] Access のサービストークンの Client Secret を、環境変数だけで渡した（`OSHIETE_HOST_ACCESS_CLIENT_ID`・`OSHIETE_HOST_ACCESS_CLIENT_SECRET`）。作ったときに、1 度しか表示されないので、安全な場所に控えた。
- [ ] `publish` が出した、回答者のパスワードを、回答者にだけ伝えた（ファイル・ログに残していない）。
- [ ] Access のアプリケーションの Destinations は、`<ホスト>/admin*` と `<ホスト>/api/admin/*` の 2 つだけ（ホスト全体を入れていない）。
- [ ] `oshiete host export` の JSON（`intent` つき）を、回答者・顧客に渡していない。
- [ ] 定義に、秘密・社内の事情を書いていない（定義の中身は、回答者が見られます）。
- [ ] 回答者に、不要な個人情報（パスワード・マイナンバーなど）を、聞いていない。
- [ ] 回答は、あなたの Cloudflare アカウントの Worker にだけ、送られます。管理画面・CLI で取り出した回答の扱い（保存先・共有）は、あなたの責任です。
- [ ] `host destroy` の前に、`--dry-run` で、対象を確かめた。バックアップ（`--backup`）を取った。`--no-backup` は、回答が要らないと確かめたときだけ使った。
- [ ] バックアップ（`backup/` の回答ファイル・CSV）には、回答者のデータが入る。リポジトリに入れず、組織のルールに従って、保管し、不要になったら廃棄する。
- [ ] Access を使っていたなら、`host destroy` のあとに、アプリケーションとサービストークンを消した（`host destroy` は、消さない）。
- [ ] 招待モード：`urls.txt`（`host invite add`・`reissue` の `--out`）を、リポジトリに入れていない（`.gitignore` に足した）。URL を、チャット・Issue・ログに貼っていない。本人にだけ渡した。
- [ ] 招待モード：アンケートの説明に、「匿名で」と書いていない（記名です）。URL が転送された疑いがあるときは、`reissue` した。
- [ ] API キー（MCP）：キーの秘密（`osk_…`）を、チャット・Issue・コードに貼っていない。`oshiete host key add --out` のファイル（`key.txt` など）を、リポジトリに入れていない（`.gitignore` に足した）。**期限**をつけた。用途ごとに、別のキーにした。読み取りだけでよいときは、`read` のキーにした。使わなくなったキーは、`oshiete host key delete` で削除した。
- [ ] MCP：AI に、削除（`oshiete_delete_survey`・`oshiete_remove_invite`）を、**あなたが頼んだときだけ**させている。記名（招待）の回答は個人情報なので、AI に読ませてよいかを、確かめた。

**配布・共同回答の回答者は、匿名です。** サーバーは、ランダムな ID（`pid`）で区別し、IP アドレスを回答と結びつけて保存しません。ただし、**共同回答では、回答者が入力した表示名（任意）が、回答と一緒に保存され、管理者に見えます。** **招待モードは、記名です**（回答は、招待者の名前に結びつき、管理者に見えます）。自由記述に、個人を特定できる情報が書かれることは、あります。回答の取り扱いは、あなたの組織のルールと、法令に従ってください。

## 10. 確認した範囲と、していない範囲

根拠は、[検証の記録](verification.md)です。

**確認したこと**

- 自動テスト（Vitest・Playwright）。実際の HTTP と SSE を含みます。
- `wrangler dev --local`（ローカルの D1・静的アセット）。共同回答は、本物の Durable Objects でも確かめました。
- Node の `oshiete host dev` ＋ 実際の Chrome（回答者 2 人・管理画面）。
- 偽の wrangler で、`deploy` のコマンドの順序・シークレットを標準入力で渡すこと・`--dry-run` の伏せ字。`host destroy` の確認・バックアップ・途中で失敗したときの再実行・`host.json` の更新（自動テスト）。
- 招待モード：自動テスト（`app/test/host/invite.test.ts` ほか）と、手元の `host dev`・`wrangler dev --local` ＋ 実際の Chrome の通し。
- API キー（MCP）：自動テスト（`app/test/host/mcp.test.ts` ほか）・手元の `host dev`・`wrangler dev --local` ＋ 実際の Chrome（キーの作成・削除）・実際の Claude Code・pi・grok（接続・ツール一覧）・oh-my-pi（マウントで 19 ツール）・`curl`。
- この文書の出力の例のうち、`init`・`deploy --dry-run`・`host dev`・`publish`・`status`・`pull`・`export`・`close`・`destroy --dry-run` と、ポート使用中・管理者の認証の失敗の出力は、手元（Node）で取りました。

**確認していないこと**

- **実際の Cloudflare へのデプロイ**：`wrangler d1 create` の出力の読み取り・Worker のない状態での非対話の `secret put`・デプロイ後の URL の読み取り・本番でのパスワードの照合（PBKDF2 100,000 回）の CPU 時間。
- Durable Objects の上限・課金（大勢が同時に入るとき）。Workers・D1 の無料枠・料金。
- Cloudflare Access（Zero Trust）・本物の公開鍵の取得・ダッシュボードの手順の文言。
- 実際の Cloudflare での更新（[6 章](#6-更新する)）と `host destroy`（実際の `wrangler delete`・`d1 delete`。「すでに無い」を wrangler のエラー文で見分ける判断。Durable Objects・シークレット・カスタムドメインが、一緒に消えるか）。
- 招待モード：実際の Cloudflare・実際の D1（`UNIQUE` 制約の挙動）・Cloudflare Access との組み合わせ。招待が入った版への、実際の Cloudflare での更新（新しい表が足されること）。
- API キー・MCP：実際の Cloudflare（`/mcp`・D1 の `api_keys`）・Access のバイパス（実際の Access）・agy・Codex・opencode の接続とツール一覧・Cursor・ChatGPT・Claude Desktop。
- ホスト型の HTML の書き出しで、`ASSETS` から `mermaid.min.js` を取る経路（実際の Workers）。
- Safari・Firefox・Windows・実機のタッチ。

最初のデプロイで、うまくいかないことがあるかもしれません。そのときは、出力を、そのまま、記録してください。

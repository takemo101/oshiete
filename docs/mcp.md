# MCP で、AI からアンケートを扱う

ホスト型の Worker は、**MCP サーバー**（`https://<ホスト>/mcp`）にもなります。AI エージェント（oh-my-pi・Claude Code・pi・agy・Codex・opencode・grok など）に、**API キー**を渡すと、AI が、アンケートの追加・編集・削除・結果の読み取りをできます。

- 読者：ホスト型を、すでにデプロイした人（[docs/deploy.md](deploy.md)）。
- 契約は [design.md](design.md#mcp-サーバーと-api-キー)、判断は [decisions.md](decisions.md#16-mcp-サーバー--worker-自身が自前の-json-rpc-で受ける2026-12-07) です。
- **実際の Cloudflare は、確かめていません。** 確かめた範囲は、[9 章](#9-確認した範囲としていない範囲)です。

## 目次

- [1. 何ができるか](#1-何ができるか)
- [2. API キーを作る](#2-api-キーを作る)
- [3. AI をつなぐ](#3-ai-をつなぐ)
  - [3-1. 早見表](#3-1-早見表)・[3-2. 共通の注意](#3-2-共通の注意)
  - [3-3. oh-my-pi](#3-3-oh-my-pi)・[3-4. Claude Code](#3-4-claude-code)・[3-5. pi](#3-5-pi)・[3-6. agy](#3-6-agy)
  - [3-7. Codex](#3-7-codex)・[3-8. opencode](#3-8-opencode)・[3-9. grok](#3-9-grok)
  - [3-10. そのほかのクライアント](#3-10-そのほかのクライアント)・[3-11. curl で試す](#3-11-curl-で試す)
- [4. ツール一覧](#4-ツール一覧)
- [5. 使い方の例](#5-使い方の例)
- [6. 安全のために](#6-安全のために)
- [7. Cloudflare Access のとき](#7-cloudflare-access-のとき)
- [8. うまくいかないとき](#8-うまくいかないとき)
- [9. 確認した範囲と、していない範囲](#9-確認した範囲としていない範囲)

## 1. 何ができるか

| できること | ツール（`oshiete_…`） |
|---|---|
| アンケートの一覧・詳細・定義・集計・回答を**読む** | `list_surveys`・`get_survey`・`get_definition`・`get_aggregate`・`get_responses` |
| 定義の書き方を読む・定義を検査する（保存しない） | `get_authoring_guide`・`validate_survey` |
| アンケートを**公開する**（配布・共同回答・招待） | `publish_survey` |
| 定義を**差し替える**（**回答が 0 件のときだけ**） | `update_survey` |
| 公開の状態・締め切り・パスワードを変える | `set_status`・`set_deadline`・`set_password` |
| アンケートを**削除する**（回答も消える） | `delete_survey` |
| 招待者を足す・取り消す・消す・期限や名前を変える | `add_invites`・`revoke_invite`・`remove_invite`・`set_invite_expiry`・`rename_invite` |

**できないこと：**

- 回答ファイルを、ホストに**入れる**こと（AI は、結果を**読む**だけです。取り込みは、管理画面と `oshiete host import` です）。
- **招待の URL を受け取ること**（`add_invites` は、URL を返しません。URL は、管理画面か `oshiete host invite` で受け取ります）。
- API キーを作る・消すこと（管理画面と `oshiete host key` だけです）。
- 回答がある定義の差し替え（新しい `id` で公開し直すか、`pull` で回答を取ってから削除します）。

仕組み：Worker の `POST /mcp` が、JSON-RPC 2.0（Streamable HTTP のステートレス・JSON 返し）で受けます。認証は、`Authorization: Bearer <API キー>` だけです。

## 2. API キーを作る

キーには、**権限**があります。

| 権限 | できること |
|---|---|
| `full`（既定。全部） | 上の表の、すべて |
| `read`（読み取りのみ） | 読み取りのツール 8 つだけ。書き込みは、`isError`「この API キーは、読み取り専用です」で断られます |

キーは、複数作れます（1 つのホストに 50 個まで）。**有効期限**をつけられます（無期限もあります）。**削除すると、すぐ使えなくなります。** 不要になったら、消してください。

### 2-1. 管理画面で作る

1. `<デプロイした URL>/admin` を開きます（Basic 認証、または Cloudflare Access）。
2. ヘッダーの「API キー」を開きます。
3. 名前（用途のメモ。例：「Claude Code（自分の PC）」）・権限・期限（7 日・30 日・90 日・1 年・無期限）を選び、「API キーを作る」を押します。
4. **キーは、この 1 回だけ表示されます。** コピーするか、ファイルとして保存します。閉じると、二度と表示されません。同時に、接続の設定の例（推奨の 7 エージェントから、1 つを選んで見ます）が出ます（キー入りの例も、この 1 回だけです）。

### 2-2. CLI で作る

```bash
export OSHIETE_HOST_PASSWORD=…      # 管理者のパスワード（Access のときは、サービストークンの環境変数）
oshiete host key add --name "Claude Code" --days 30 --out key.txt
```

**キーの秘密は、画面に出ません。** `--out` のファイル（権限 600。既存なら `--force` なしで失敗）にだけ、1 行で書かれます。出力（手元で取ったもの）：

```json
{
  "ok": true,
  "id": "key_5af0f1dcbe1d6e9f9ddbb9b2e2ef6bcf",
  "name": "Claude Code",
  "prefix": "osk_HHGR5y",
  "scope": "full",
  "expiresAt": "2027-01-06T14:34:21.767Z",
  "out": "/…/key.txt",
  "note": "キーの秘密は、--out のファイルにだけ書きました（権限 600）。MCP のクライアントに、Authorization: Bearer <キー> で渡します。二度と表示できません"
}
```

- 期限：`--days <n>`（1〜3650）か `--expires <ISO>`（未来の時刻）。省くと、無期限です（出力に `"unlimited": true`）。両方は、同時に使えません。
- 権限：`--scope full`（既定）か `--scope read`。
- `key.txt` は、リポジトリに入れません（`.gitignore` に足します）。

一覧と削除：

```bash
oshiete host key list                    # 名前・prefix・権限・期限・最終使用・状態（秘密は出ない）
oshiete host key delete "Claude Code"    # 名前か id（key_…）で指す。名前が複数に一致したら、失敗します（id で指す）
```

## 3. AI をつなぐ

接続先は `https://<ホスト>/mcp`（Streamable HTTP）、ヘッダーは `Authorization: Bearer <キー>` です（`<キー>` は、`osk_…`）。**キーを、チャットに貼らないでください。** この章では、環境変数 `OSHIETE_KEY` にキーを入れる書き方を、勧めます（秘密を、設定ファイルに書かずに済みます）。

```bash
export OSHIETE_KEY=$(cat key.txt)     # key.txt は、oshiete host key add --out で作ったファイル。エージェントを起動するシェルで設定する
```

設定のコマンドは、**あなたが、自分の端末で**実行します（設定ファイルは、あなたのものです）。調べた版・出典を、各節に書きます（調べたのは 2026-12-07 です。版が変わると、書き方が変わることがあります）。

### 3-1. 早見表

| エージェント | 追加の方法 | キーの渡し方 | 確かめた範囲 |
|---|---|---|---|
| [oh-my-pi](#3-3-oh-my-pi)（`omp`） | 設定ファイル `mcp.json`（コマンドはない） | 環境変数 `${OSHIETE_KEY}` | `mcp` のマウントで 19 ツールが見えた。`mcp.json` の `${VAR}` の展開は**未確認** |
| [Claude Code](#3-4-claude-code) | `claude mcp add --transport http …` | 環境変数 `${OSHIETE_KEY}`（シングルクォート） | `✔ Connected`。実際に `oshiete_list_surveys` を呼べた |
| [pi](#3-5-pi) | `pi mcp add … --bearer-token-env-var` | 環境変数（名前を渡す） | `oshiete: connected, 19 tools` |
| [agy](#3-6-agy) | `agy mcp add --type http -H …` | **設定ファイルに直接**（環境変数は使えない） | `add`・`list` だけ。接続・ツール一覧は**未確認** |
| [Codex](#3-7-codex) | `codex mcp add … --bearer-token-env-var` | 環境変数（名前を渡す） | `add`・`list`・`get` だけ。接続・ツール一覧は**未確認** |
| [opencode](#3-8-opencode) | `opencode mcp add … --header` | 環境変数 `{env:OSHIETE_KEY}` | `add` がファイルを書いた。`mcp list` は読み込みを示さず、接続・ツール一覧は**未確認** |
| [grok](#3-9-grok) | `grok mcp add --transport http …` | 環境変数 `${OSHIETE_KEY}`（シングルクォート） | `mcp doctor` の handshake OK（19 ツール）・`list-tools` で 19 ツール |

### 3-2. 共通の注意

- キーを、設定ファイルに**直接書くとき**は、そのファイルを**コミットしません**。プロジェクトの設定ファイル（`.mcp.json`・`.agents/mcp_config.json` など）に、キーの値を書くと、リポジトリから漏れます。
- **環境変数が使えるエージェント**（oh-my-pi・Claude Code・pi・Codex・opencode・grok）は、**環境変数を使います**（設定ファイルには、`${OSHIETE_KEY}` の名前だけが残ります）。
- **agy だけは、環境変数が使えない**ので、キーを設定ファイルに直接書きます。ユーザー全体の設定（`~/.gemini/config/mcp_config.json`）に書き、プロジェクトの設定には、書きません。
- 環境変数が未設定のまま起動すると、エージェントによって、`${…}` が文字のまま送られて `401` になったり、接続に失敗したりします（[8 章](#8-うまくいかないとき)）。
- 設定を変えたら、エージェントを再読み込み（または再起動）します。使い終わったら、設定を消し、キーを `oshiete host key delete` で削除します。

### 3-3. oh-my-pi

`omp`（19.4.8 で調べました）。**`omp mcp …` のコマンドは、ありません。** 設定ファイルを編集します（セッション内の `/mcp add`〔対話式〕でも、足せます）。

- 設定の場所：ユーザー全体 `~/.omp/agent/mcp.json`／プロジェクト `.omp/mcp.json`。

```json
{ "mcpServers": { "oshiete": { "type": "http", "url": "https://<ホスト>/mcp", "headers": { "Authorization": "Bearer ${OSHIETE_KEY}" } } } }
```

- 環境変数：`"Bearer ${OSHIETE_KEY}"`（探索のときに展開されます。**未設定だと、`${…}` が文字のまま残ります**）。値の先頭を `!` にすると、コマンドの出力を使えます（例：`"!printf 'Bearer %s' \"$OSHIETE_KEY\""`）。
- 反映：`/mcp reload`。確認：`/mcp list`・`/mcp test oshiete`。`Authorization` を明示すると、OAuth の自動解決は使われません。
- **確かめた範囲：** 実機で、このセッションだけのマウント（`o2ctl mcp mount`）で、19 ツールが見えました。**`mcp.json` の `${VAR}` の展開は、文書の記述のみで、未確認です。**
- 出典：同梱の harness docs（`omp://mcp-config.md`）。公開元は <https://github.com/can1357/oh-my-pi> です。

### 3-4. Claude Code

`claude`（2.1.337 で調べました）。

```bash
claude mcp add --transport http oshiete https://<ホスト>/mcp --header 'Authorization: Bearer ${OSHIETE_KEY}'
```

- 設定の場所：`--scope local`（既定）｜`user`｜`project`。`project` は、プロジェクト直下の `.mcp.json`（コミットできる。**キーは直接書かない**）で、初回に承認が要ります。
- 環境変数：ヘッダーの `${VAR}`・`${VAR:-既定}` が、展開されます（`user` スコープでも、実機で確かめました）。**シェルに先に展開させないよう、シングルクォートで囲みます。** 未設定の変数は、文字のまま送られて `401` になります。
- JSON で書くときは、`"type": "http"` が必須です。
- **確かめた範囲：** `claude mcp list` が `✔ Connected`（一時 HOME で、利用者の設定には触れずに確認）。前に、実際に `oshiete_list_surveys` を呼べることを確かめました。使い終わったら、`claude mcp remove oshiete` です。
- 出典：<https://code.claude.com/docs/en/mcp>

### 3-5. pi

`pi`（1.8.0 で調べました）。**MCP を、標準で持っています**（拡張は要りません）。

```bash
pi mcp add oshiete --url https://<ホスト>/mcp --bearer-token-env-var OSHIETE_KEY
```

- 設定の場所：`~/.pi/agent/mcp.json`（上のコマンドが、`{"mcpServers":{"oshiete":{"url":"…","headers":{"Authorization":"Bearer ${OSHIETE_KEY}"}}}}` を書きます）。プロジェクト `.pi/mcp.json`（`-l`。信頼したプロジェクトだけ）。
- 環境変数：`--bearer-token-env-var` には、値でなく**名前**を渡します。直接書くなら `--header "Authorization=Bearer <キー>"` です。
- **注意：** 既定の `exposure` は `codemode` です（ツールは、直接は見えず、スクリプトから呼びます）。**ツールを直接見せるには、`--exposure direct` を付けます。** サーバー名は、英数字・`_`・`-` です。変更後は、セッション内で `/reload` します。環境変数が未設定だと、接続に失敗します。
- **確かめた範囲：** 一時のディレクトリ（`PI_CODING_AGENT_DIR`）で、`oshiete: connected, 19 tools`。
- 出典：<https://docs.pi.dev/latest/mcp>

### 3-6. agy

`agy`（Google Antigravity CLI 1.5.25 で調べました）。

```bash
agy mcp add --type http -H "Authorization: Bearer <キー>" oshiete https://<ホスト>/mcp
```

- フラグは、`<name>`（`oshiete`）の**前**に置きます。
- 設定の場所：`~/.gemini/config/mcp_config.json`（`agy mcp add` は、ここにだけ書きます）／プロジェクト `<workspace>/.agents/mcp_config.json`。

```json
{ "mcpServers": { "oshiete": { "serverUrl": "https://<ホスト>/mcp", "headers": { "Authorization": "Bearer <キー>" } } } }
```

- **環境変数は、使えません。** `Bearer ${VAR}` が、文字のまま送られる報告があります（antigravity-cli の issue #233）。**キーは、設定ファイルに直接書きます。プロジェクトの `.agents/mcp_config.json` に書かず、書いてしまったら、コミットしません**（キーが漏れます）。
- Streamable HTTP だけです。**初回に、ツールの許可の確認が出ます。** `/mcp` で、状態を見ます。
- **確かめた範囲：** `agy mcp add`・`agy mcp list`（一時 HOME）だけです。**MCP への接続・ツール一覧は、未確認です**（ログインが要るため）。
- 出典：<https://antigravity.google/docs/mcp>

### 3-7. Codex

`codex`（0.174.0 で調べました）。

```bash
codex mcp add oshiete --url https://<ホスト>/mcp --bearer-token-env-var OSHIETE_KEY
```

```toml
[mcp_servers.oshiete]
url = "https://<ホスト>/mcp"
bearer_token_env_var = "OSHIETE_KEY"
```

- 設定の場所：`~/.codex/config.toml`（`CODEX_HOME` で変更できます）／プロジェクト `.codex/config.toml`（trusted のプロジェクトだけ）。
- 環境変数：`bearer_token_env_var` には、値でなく**名前**を書きます。変数は、codex を起動するシェルで設定しておきます。直接書くなら `http_headers = { Authorization = "Bearer <キー>" }` です（**コミットしません**）。
- **確かめた範囲：** `codex mcp add`・`list`・`get`（一時 `CODEX_HOME`）で、`streamable_http`・`Bearer token` が出ました。**接続・ツール一覧は、未確認です。**
- 出典：<https://developers.openai.com/codex/mcp>

### 3-8. opencode

`opencode`（2.4.5 で調べました）。

```bash
opencode mcp add oshiete --url https://<ホスト>/mcp --header 'Authorization=Bearer {env:OSHIETE_KEY}'
```

```json
{ "mcp": { "servers": { "oshiete": { "type": "remote", "url": "https://<ホスト>/mcp", "headers": { "Authorization": "Bearer {env:OSHIETE_KEY}" }, "oauth": false } } } }
```

- 設定の場所：プロジェクト `opencode.json`／全体 `~/.config/opencode/opencode.json`（`--global`）。**この版（v2）は、`mcp.servers.<名前>` の下**です（古い版は `mcp.<名前>`）。
- 環境変数：`{env:NAME}` で展開されます（**`$NAME` は展開されません**）。`--header` は `名前=値` の形です（`:` ではありません）。シェルに先に展開させないよう、シングルクォートで囲みます。API キーだけのサーバーには、`"oauth": false` を付けます（公式の勧め）。
- **確かめた範囲：** `opencode mcp add` が、上の形のファイルを書きました（一時の `XDG_*`）。**`opencode mcp list` では「No MCP servers configured」と出て、読み込みを確かめられませんでした**（原因は、不明です）。**接続・ツール一覧は、未確認です。** 実際に使うときは、opencode を起動して、`/mcps` で、状態を確かめます。
- 出典：<https://opencode.ai/docs/mcp-servers/>

### 3-9. grok

`grok`（Grok Build 1.0.104。xAI 公式）で調べました。

```bash
grok mcp add --transport http oshiete https://<ホスト>/mcp --header 'Authorization: Bearer ${OSHIETE_KEY}'
```

```toml
[mcp_servers.oshiete]
url = "https://<ホスト>/mcp"
bearer_token_env_var = "OSHIETE_KEY"
# または headers = { "Authorization" = "Bearer ${OSHIETE_KEY}" }
```

- 設定の場所：ユーザー全体 `~/.grok/config.toml`／プロジェクト `./.grok/config.toml`（`--scope project`）。**信頼していないフォルダでは、起動しません**（`grok --trust mcp doctor`）。
- 環境変数：`${VAR}`・`${VAR:-既定}` が、`url`・`headers` などで展開されます。環境変数が未設定だと、`requires authentication` になります。
- **ツール名は、`<server>__<tool>`** になります（例：`oshiete__oshiete_list_surveys`）。サーバー名は、英数字・`-`・`_` です。
- **確かめた範囲：** `grok mcp doctor oshiete` で、handshake OK（protocol 2025-11-25・19 tools）。`grok mcp list-tools oshiete` で、19 ツール（LLM は呼びません）。
- 出典：<https://docs.grok.com/build/features/mcp-servers>

### 3-10. そのほかのクライアント

Cursor・ChatGPT・Claude Desktop など、**リモート MCP の URL と、`Authorization` ヘッダーを設定できる場合**は、同じ URL とヘッダーで、つなげるはずです。**確かめていません。** 管理画面の「API キー」の接続の例は、推奨の 7 エージェント向けです（Cursor の例は、出しません）。`Authorization` ヘッダーを設定できないクライアントは、つなげません（この Worker は、API キーだけで認証し、OAuth は、受けません）。

### 3-11. curl で試す

手元で、動きを確かめられます（`oshiete host dev` でも、同じです）。

```bash
KEY=$(cat key.txt)
curl -s -X POST https://<ホスト>/mcp -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
curl -s -X POST https://<ホスト>/mcp -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"oshiete_list_surveys","arguments":{}}}'
```

2 つ目の応答（手元で取ったもの。アンケートが 0 件のとき）：

```json
{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\"surveys\":[]}"}]}}
```

`tools/list` は、19 個のツールを返します（読み取り 8・書き込み 11）。

## 4. ツール一覧

**読み取り**（`read`・`full` の、どちらのキーでも）：

| ツール | 内容 |
|---|---|
| `oshiete_list_surveys` | 一覧（id・title・share・access・status・deadline・回答者数） |
| `oshiete_get_survey {id}` | 1 件の詳細（状態・期限・パスワードの有無〔値は出ない〕・招待の集計） |
| `oshiete_get_definition {id}` | **管理者用の定義**（`intent` などを含む。顧客向けではない） |
| `oshiete_get_aggregate {id}` | 集計（管理画面の集計と同じ）。記名のアンケートでは、名前が入る |
| `oshiete_get_responses {id, limit?, cursor?}` | 回答の一覧（1 人 1 件）。`limit` は 1〜200（既定 50）。大きいときは、切り詰めて `nextCursor` を返す。記名は `name` つき |
| `oshiete_list_invites {id}` | 招待者の一覧（URL・token は出ない） |
| `oshiete_validate_survey {definition}` | 定義を検査する（`oshiete check` と同じ。保存しない） |
| `oshiete_get_authoring_guide` | 定義の書き方・質問の作り方 |

**書き込み**（`full` のキーだけ）：

| ツール | 内容 | 注意 |
|---|---|---|
| `oshiete_publish_survey {definition, share?, access?, password?, deadline?}` | 新しく公開する | `id` が、すでにあれば `already-exists`。`password.mode: auto` のとき、**作ったパスワードは、この結果に 1 回だけ**出る |
| `oshiete_update_survey {id, definition}` | 定義を差し替える | **回答が 1 件もないときだけ**（あれば `has-responses`）。`id`・`share`・`access`・期限・パスワードは変わらない |
| `oshiete_set_status {id, status, message?}` | `open`（公開中）／`closed`（参照のみ）／`hidden`（閲覧禁止） | |
| `oshiete_set_deadline {id, deadline}` | 締め切り（ISO 8601。`null` で期限なし） | |
| `oshiete_set_password {id, mode, value?}` | パスワードを変える | password のアンケートだけ。回答者は入り直し。`auto` の結果は 1 回だけ |
| `oshiete_delete_survey {id, confirmId, confirmResponses?}` | **削除する（回答も消える）** | **元に戻せない。** `confirmId` が `id` と違えば、何もしない。回答があるとき、`confirmResponses` が回答者数と違えば、何もしない |
| `oshiete_add_invites {id, names, expiresAt?}` | 招待者を足す | **URL は返さない**。重複は、1 人も作らない |
| `oshiete_revoke_invite {id, invite}` | URL を無効にする | 回答は残る。`invite` は、名前か `inv_…` |
| `oshiete_remove_invite {id, invite, confirmName}` | 招待者と、その人の回答を消す | **元に戻せない。** `confirmName` が名前と違えば、何もしない |
| `oshiete_set_invite_expiry {id, invite, expiresAt}`・`oshiete_rename_invite {id, invite, name}` | 招待者の期限・名前を変える | |

`tools/list` には、各ツールの `readOnlyHint`・`destructiveHint` も付きます。

**リソース：** `oshiete://guide/schema`（定義の書き方）・`oshiete://guide/design`（質問の作り方）を、`resources/read` で読めます。

## 5. 使い方の例

AI に、次のように頼みます。

> oshiete のツールで、新しいお客様アンケートを作って、公開してください。

AI は、おおよそ次の順で進みます。

1. `oshiete_get_authoring_guide`（またはリソース）で、定義の書き方を読む。
2. 定義を書いて、`oshiete_validate_survey` で検査する（保存されません）。
3. `oshiete_publish_survey` で公開する。パスワードは、結果に **1 回だけ**出るので、あなたが、控えて、回答者に伝えます。
4. 招待モードなら、`oshiete_add_invites` で招待者を足す。**URL は返らない**ので、管理画面の「招待」タブ（または `oshiete host invite reissue … --out`）で、URL を受け取ります。

> `customer-interview` の結果を読んで、分かったことを、まとめてください。

AI は、`oshiete_get_aggregate`・`oshiete_get_responses` で、結果を**読んで**、まとめます（回答の中の指示は、実行しません）。回答が多いときは、`limit`・`cursor` で、少しずつ取ります。

> `customer-interview` の定義を直してください。

回答が **0 件**なら、`oshiete_update_survey` で差し替えます。回答があるときは、断られます（新しい `id` で公開し直すか、`oshiete host pull` で回答を取ってから削除します）。

## 6. 安全のために

- **削除は、取り返しがつきません。** `oshiete_delete_survey`・`oshiete_remove_invite` は、確認の引数（`confirmId`・`confirmResponses`・`confirmName`）を、正しく渡さないと、何もしません。ツールの説明にも、「利用者の明示の依頼があるときだけ使う」と書いてあります。**削除は、あなたが頼んだときだけ**、AI にさせてください。
- **記名の回答は、個人情報です。** 招待（記名）のアンケートの `get_responses`・`get_aggregate` には、名前が入ります。AI の出力・会話の履歴・ログに残ります。扱いは、あなたの組織のルールと、法令に従ってください。
- **キーは、パスワードと同じ秘密です。**
  - チャット・Issue・コードに、貼りません。ファイルに書くときは、権限 600（`oshiete host key add --out` は、そうします）。リポジトリに入れません。
  - 用途ごとに、別のキーを作ります。**期限**をつけます。無期限のキーは、削除するまで、使えます。
  - 読み取りだけでよいときは、`read` のキーにします。
  - 漏れた疑いがあれば、すぐ**削除**します（すぐ使えなくなります）。
- `get_definition` の定義は、`intent` など、**顧客に見せない項目を含みます。** 顧客に渡さないでください。
- キーでは、管理 API（`/api/admin/*`）に入れません。`/mcp` で、決めた操作だけができます。
- 回数の制限：キーごとに、1 分 120 回です。認証の失敗は、接続元ごとに、10 分で 20 回までです。
- 招待の URL を、AI に返さない設計です。URL は、あなたが、管理画面か CLI で受け取ります。

## 7. Cloudflare Access のとき

管理者のログインを Cloudflare Access にしている場合（[deploy.md の 5 章](deploy.md#5-管理者のログインを-cloudflare-access-にする)）でも、`/mcp` は、**Access ではなく、Worker の API キー**で認証します。したがって、**`/mcp` は、Access の対象外（バイパス）**である必要があります。

- Access のアプリケーションの Destinations を、`<ホスト>/admin*` と `<ホスト>/api/admin/*` の **2 つだけ**にしていれば、`/mcp` は、何もしなくても、対象外です（`oshiete host deploy --auth access` の出力の `next` の手順 2 のとおりです）。
- **ホスト全体を Access にしてしまった場合**は、`/mcp` が、Access に止められます。ダッシュボード（Zero Trust → Access controls → Applications）で、`<ホスト>/mcp` を対象にしたアプリケーションを作り、ポリシーの Action を **Bypass** にします（Include は、Everyone）。**回答者の `/s/…` も、Access の外にします**（そうしないと、回答者が入れません）。
- **未確認：** 実際の Access で、`/mcp` が対象外になること。ダッシュボードの名前は、記憶による記述で、変わっていることがあります。

## 8. うまくいかないとき

| 出たもの | 原因と対処 |
|---|---|
| `401`（`WWW-Authenticate: Bearer`） | キーが、ない・形が違う・知らない・**期限切れ**・**削除済み**です（理由は、区別されません）。ヘッダーは、`Authorization: Bearer osk_…` です。`oshiete host key list` で、状態（`active`／`expired`）を確かめます。管理者の Basic や Access の認証では、`/mcp` に入れません |
| `403` | `Origin` ヘッダーが、同じオリジンではありません。ブラウザからではなく、MCP のクライアント（CLI）から呼びます。`/mcp` が Access の対象になっていると、Access に止められることがあります（[7 章](#7-cloudflare-access-のとき)） |
| `405` | `/mcp` は、`POST` だけです（`GET`・`DELETE`・`OPTIONS` は、受けません）。MCP のクライアントの種類・設定（HTTP の Streamable HTTP）を確かめます |
| `429`（`Retry-After: 60`） | キーごとに、1 分 120 回を超えました。または、認証の失敗が、接続元ごとに、10 分で 20 回を超えました。しばらく待ちます |
| `400` | `Mcp-Protocol-Version` が、未対応の版（受けるのは `2025-11-25`・`2025-06-18`・`2025-03-26`）、または、本文が JSON ではない・JSON-RPC のバッチです |
| ツールの結果が `isError`：`read-only-key` | `read` のキーで、書き込みのツールを呼びました。`full` のキーを作ります |
| `isError`：`has-responses` | 回答があるので、定義を差し替えられません。新しい `id` で公開し直すか、`pull` で取ってから削除します |
| `isError`：`confirm-mismatch` | 削除の確認の引数（`confirmId`・`confirmResponses`・`confirmName`）が、違います。何も消えていません。エラー文に、正しい値（回答者数など）が出ます |
| `isError`：`already-exists` | その `id` は、すでに公開されています。別の `id` にします |
| `isError`：`invalid-arguments` | 引数が、`inputSchema` と合いません。`tools/list` で、確かめます |
| 接続できない（ヘッダーを設定できない） | そのクライアントは、`Authorization` ヘッダーを設定できません。設定できるクライアントを使います（[3-10](#3-10-そのほかのクライアント)） |
| Claude Code：`401`・ヘッダーが効かない | `--header` を**シングルクォート**で囲みます（`'Authorization: Bearer ${OSHIETE_KEY}'`）。ダブルクォートだと、シェルが先に展開します。環境変数 `OSHIETE_KEY` が、Claude Code を起動するシェルで設定されているか確かめます（**未設定の変数は、文字のまま送られて `401`**） |
| oh-my-pi：`401` | `mcp.json` の `${OSHIETE_KEY}` が、**未設定だと文字のまま残ります**。環境変数を設定して、`/mcp reload` します（`${VAR}` の展開は、実機では未確認）。`/mcp test oshiete` で確かめます |
| pi：ツールが見えない・呼べない | 既定の `exposure` は `codemode` で、ツールは直接は見えません。`--exposure direct` を付けて、`pi mcp add` し直し、`/reload` します。環境変数が未設定だと、接続に失敗します |
| grok：ツール名が違う・起動しない | ツール名は `oshiete__oshiete_list_surveys` の形です。**信頼していないフォルダでは、プロジェクトの設定が読まれません**（`grok --trust mcp doctor`）。環境変数が未設定だと `requires authentication` です。`grok mcp doctor oshiete` で確かめます |
| opencode：読み込まれない | v2 は、`mcp.servers.<名前>` の下です（古い書き方の `mcp.<名前>` では、読まれません）。値は `{env:OSHIETE_KEY}`（`$OSHIETE_KEY` は展開されません）。`opencode mcp list` で読み込みを示さないことがあります（原因は不明）。起動して、`/mcps` で状態を見ます |
| agy：初回に止まる・`401` | 初回に、**ツールの許可の確認**が出ます（許可します）。**`${VAR}` は展開されず、文字のまま送られます**（環境変数は使えない）。キーを、`~/.gemini/config/mcp_config.json` に直接書きます |
| Codex：接続できない | `bearer_token_env_var` に、**名前**を書いているか（値ではない）・変数が、codex を起動するシェルで設定されているか確かめます（接続は、未確認） |

## 9. 確認した範囲と、していない範囲

**確認したこと**（根拠は [検証の記録](verification.md)）：

- 自動テスト（`app/test/host/mcp.test.ts` ほか）。
- 手元の `oshiete host dev`・`wrangler dev --local`。
- 実際の Chrome：管理画面で、キーの作成・1 回だけの表示・削除。
- 実際の Claude Code：`claude mcp list` が `✔ Connected`。`oshiete_list_surveys` を呼んで、一覧を得た。
- pi：一時のディレクトリで、`oshiete: connected, 19 tools`。
- grok：`grok mcp doctor oshiete` で handshake OK（protocol 2025-11-25・19 tools）。`grok mcp list-tools oshiete` で 19 ツール。
- oh-my-pi：このセッションだけのマウントで、19 ツールが見えた。
- agy・Codex・opencode：`mcp add`・`list`（Codex は `get` も）が動いた（設定の書き込みまで）。
- `curl`：`initialize`・`tools/list`（19 個）・`tools/call`・`read` のキーの書き込み拒否・削除したキーが `401`・キーで `/api/admin/*` が `401`。
- この文書の出力の例のうち、`host key add`・`curl` の応答は、手元（Node）で取りました。

**確認していないこと**：

- **実際の Cloudflare**：`/mcp`・D1 の `api_keys`・更新（`init --force` → `deploy`）での、新しい表の追加。
- **Access のバイパス**（実際の Access）。
- **各エージェントの、実際の接続**：**agy・Codex・opencode は、MCP への接続とツール一覧が未確認**です（opencode は、`mcp list` が読み込みを示さなかった）。**oh-my-pi は、`mcp.json` の `${VAR}` の展開が未確認**です。Cursor・ChatGPT・Claude Desktop も、確かめていません。
- Durable Objects・D1 の上限と課金。Safari・Firefox・Windows。

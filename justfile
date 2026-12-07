# oshiete の、よく使う操作。`just` で一覧が出る（just 1.x）。
# ホスト型の操作は、プロジェクトのルートの `admins.txt`（1 行目 `ユーザー名:パスワード`。Git の対象外）の、パスワードを使う。
# 管理者のパスワードを、コマンドの引数・シェルの履歴に残さないよう、`admins.txt` から読む。

set shell := ["bash", "-cu"]

oshiete := "node skills/oshiete/oshiete.js"
admins  := "admins.txt"
host_dir := "oshiete-host"

# 一覧を出す
default:
    @just --list --unsorted

# ---------- 開発 ----------

# 依存を入れる
install:
    pnpm install

# skills/oshiete/ にビルドする（画面・CLI・ホスト型）
build:
    pnpm build

# 型・lint
check:
    pnpm typecheck
    pnpm lint

# 単体テスト
test:
    pnpm test

# e2e テスト（実 Chrome）
e2e:
    pnpm test:e2e

# 全部（ビルド → 型・lint → テスト → e2e）
verify: build check test e2e

# ---------- ホスト型：手元 ----------

# 手元（Node）で、ホスト型を動かす（管理画面は http://127.0.0.1:{{port}}/admin）
host-dev port="8787":
    OSHIETE_ADMINS="$(cat {{admins}})" {{oshiete}} host dev --port {{port}}

# ---------- ホスト型：Cloudflare ----------

# Cloudflare にログイン（初回だけ。ブラウザが開く）
host-login:
    npx wrangler login

# oshiete-host/ を作る
host-init name="oshiete-host":
    {{oshiete}} host init --dir {{host_dir}} --name {{name}}

# デプロイの内容を確かめる（何も実行しない）
host-deploy-dry:
    {{oshiete}} host deploy --dir {{host_dir}} --admins-file {{admins}} --dry-run

# デプロイする
host-deploy:
    {{oshiete}} host deploy --dir {{host_dir}} --admins-file {{admins}}

# 新しい版に更新する（worker.js・schema.sql・public/ を新しくして、デプロイ。wrangler.jsonc は残す）
host-update:
    {{oshiete}} host init --dir {{host_dir}} --force
    {{oshiete}} host deploy --dir {{host_dir}} --admins-file {{admins}}

# アンケートを公開する（share: distribute｜collaborate）
host-publish file share="distribute":
    OSHIETE_HOST_PASSWORD="$(head -1 {{admins}} | cut -d: -f2-)" {{oshiete}} host publish {{file}} --share {{share}}

# アンケートの一覧と状態
host-status:
    OSHIETE_HOST_PASSWORD="$(head -1 {{admins}} | cut -d: -f2-)" {{oshiete}} host status

# 回答を、answers/<id>/ に書き出す（回答ファイルと CSV）
host-pull id:
    OSHIETE_HOST_PASSWORD="$(head -1 {{admins}} | cut -d: -f2-)" {{oshiete}} host pull {{id}} --out answers/{{id}} --csv answers/{{id}}/table.csv

# 参照のみにする（公開停止）
host-close id:
    OSHIETE_HOST_PASSWORD="$(head -1 {{admins}} | cut -d: -f2-)" {{oshiete}} host close {{id}}

# 閲覧禁止にする
host-hide id:
    OSHIETE_HOST_PASSWORD="$(head -1 {{admins}} | cut -d: -f2-)" {{oshiete}} host hide {{id}}

# 公開に戻す
host-open id:
    OSHIETE_HOST_PASSWORD="$(head -1 {{admins}} | cut -d: -f2-)" {{oshiete}} host open {{id}}

# 消す対象を確かめる（何も実行しない）
host-destroy-dry:
    {{oshiete}} host destroy --dir {{host_dir}} --backup backups --dry-run

# Worker と D1 を消す（先に backups/ に、全アンケートの回答を書き出す）。名前を打って確認する
host-destroy confirm:
    OSHIETE_HOST_PASSWORD="$(head -1 {{admins}} | cut -d: -f2-)" {{oshiete}} host destroy --dir {{host_dir}} --backup backups --confirm {{confirm}}

// ホスト型のコマンドが外へ出る口（ポート）：HTTP・wrangler の子プロセス・環境変数・乱数・ローカルのホスト。
// 実際のものは main.ts で渡す。テストは、偽物を渡す（実際の Cloudflare・ネットワークに触らない）。

/** `fetch` と同じ形（管理者 API を呼ぶ） */
export type FetchLike = typeof globalThis.fetch;

export interface ProcessRequest {
  readonly command: string;
  /** 引数の配列（シェルの文字列にしない：値が、シェルに解釈されない） */
  readonly args: readonly string[];
  readonly cwd: string;
  /** 標準入力に流す文字（シークレットの値は、引数でなく、ここで渡す） */
  readonly stdin?: string;
}

export interface ProcessOutcome {
  /** 終了コード。起動できなかったときは 127 */
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 子プロセスを動かす（`wrangler`） */
export interface ProcessRunner {
  run(req: ProcessRequest): Promise<ProcessOutcome>;
}

export interface DevOptions {
  readonly port: number;
  /** 保存先（JSON のファイル） */
  readonly dir: string;
  /** OSHIETE_ADMINS の中身（1 行 1 人） */
  readonly admins: string;
  readonly sessionSecret?: string;
  /** app.html・admin.html・admin.js・mermaid.min.js のあるディレクトリ */
  readonly publicDir: string;
  /** 管理者の認証の方式（なければ basic）。access のときの設定は、環境変数の値を、そのまま渡す */
  readonly auth?: 'basic' | 'access';
  readonly accessTeam?: string;
  readonly accessAud?: string;
  /** 手元の試し用：Access の公開鍵（JWKS）の JSON ファイル。ネットワークの代わり */
  readonly accessJwksFile?: string;
}

export interface DevServer {
  readonly url: string;
  close(): Promise<void>;
}

export interface HostEnv {
  /** `skills/oshiete/host/`（worker.js・schema.sql・wrangler.template.jsonc・public/）の場所 */
  readonly templateDir: string;
  readonly fetch: FetchLike;
  readonly runner: ProcessRunner;
  /** 環境変数を読む */
  readonly env: (name: string) => string | undefined;
  /** 乱数のバイト列を、16 進にした文字（`bytes` バイト） */
  readonly randomHex: (bytes: number) => string;
  /** Node で、ホスト型のアプリを動かす（`host dev`） */
  readonly startDev: (opts: DevOptions) => Promise<DevServer>;
  /** Ctrl-C（SIGINT・SIGTERM）が来たら解決する */
  readonly interrupted: () => Promise<void>;
}

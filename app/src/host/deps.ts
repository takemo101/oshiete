// ホスト型のアプリが使うもの（ポートと、組み立ての材料）。Workers でも Node でも、同じアプリに、これを渡す。

import type { AccessKeys, AdminAuthSetting, Clock, HostRepository, RandomSource, RoomPort } from '../shared';
import type { Guides } from './embedded';

/** 静的アセット（画面・管理画面・mermaid）。Workers は `ASSETS` バインディング、Node はファイル。ないときは undefined */
export interface HostAssets {
  /** `app.html`・`admin.html`・`admin.css`・`admin.js`・`mermaid.min.js`・`assets/<名前>` */
  get(name: string): Promise<Response | undefined>;
}

export interface HostSecrets {
  /** `OSHIETE_ADMINS`。basic：1 行 1 人（`ユーザー名:パスワード` か `ユーザー名:sha256=<16 進>`）。access：1 行 1 つ（メールアドレスか `token:<クライアント ID>`） */
  readonly admins: string;
  /** クッキーの署名（HMAC）の鍵。16 字以上 */
  readonly sessionSecret: string;
}

export interface HostDeps {
  readonly repo: HostRepository;
  /** 共同回答（`share:"collaborate"`）の部屋。Workers は Durable Object、Node は、インメモリ */
  readonly rooms: RoomPort;
  readonly clock: Clock;
  readonly random: RandomSource;
  readonly assets: HostAssets;
  readonly secrets: HostSecrets;
  /** 管理者の認証の方式（`adminAuthSetting` で読んだもの）。なければ basic */
  readonly adminAuth?: AdminAuthSetting;
  /** Access の公開鍵（JWKS）の入手先。`adminAuth.mode` が `access` のときは必須 */
  readonly accessKeys?: AccessKeys;
  /**
   * 総当たり対策のための、接続元の識別。Workers は `cf-connecting-ip`（Cloudflare が付け直す）。
   * 信頼できる値がないときは、全員が同じ「不明」になる（安全な側：全員で回数を分け合う）。
   */
  /** 定義の書き方（MCP のリソース・ツール）。Worker はビルド時に埋め込む。なければ、読めない旨を返す */
  readonly guides?: Guides;
  /** oshiete の版（MCP の serverInfo）。なければ 0.0.0-dev */
  readonly version?: string;
  readonly clientIp?: (req: Request, env: unknown) => string;
}

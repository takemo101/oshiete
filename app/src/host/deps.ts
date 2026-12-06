// ホスト型のアプリが使うもの（ポートと、組み立ての材料）。Workers でも Node でも、同じアプリに、これを渡す。
import type { Clock, HostRepository, RandomSource, RoomPort } from '../shared';

/** 静的アセット（画面・管理画面・mermaid）。Workers は `ASSETS` バインディング、Node はファイル。ないときは undefined */
export interface HostAssets {
  /** `app.html`・`admin.html`・`admin.css`・`admin.js`・`mermaid.min.js`・`assets/<名前>` */
  get(name: string): Promise<Response | undefined>;
}

export interface HostSecrets {
  /** `OSHIETE_ADMINS`（1 行 1 人：`ユーザー名:パスワード` か `ユーザー名:sha256=<16 進>`） */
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
  /**
   * 総当たり対策のための、接続元の識別。Workers は `cf-connecting-ip`（Cloudflare が付け直す）。
   * 信頼できる値がないときは、全員が同じ「不明」になる（安全な側：全員で回数を分け合う）。
   */
  readonly clientIp?: (req: Request, env: unknown) => string;
}

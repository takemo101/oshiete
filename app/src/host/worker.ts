// Cloudflare Workers の入口。バインディング：`DB`（D1）・`ASSETS`（静的アセット）・`ROOM`（Durable Object。共同回答の部屋）、変数：`OSHIETE_AUTH`（basic｜access）・`OSHIETE_ACCESS_TEAM`・`OSHIETE_ACCESS_AUD`、シークレット：`OSHIETE_ADMINS`・`OSHIETE_SESSION_SECRET`。
// アプリは、isolate ごとに 1 回だけ作る（バインディングは、isolate の間、変わらない）。
import { adminAuthSetting, webRandom } from '../shared';
import { createAccessKeys } from './access-keys';
import { createHostApp } from './app';
import { D1HostRepository, type D1Like } from './d1-repository';
import type { HostAssets } from './deps';
import { EMBEDDED_GUIDES, EMBEDDED_VERSION } from './embedded';
import { type DurableNamespaceLike, DurableRoomPort } from './room-proxy';

// Wrangler が、この名前で、クラスを見つける（`durable_objects.bindings` の `class_name`）
export { RoomDurableObject } from './room-do';

interface Env {
  readonly DB: D1Like;
  readonly ROOM?: DurableNamespaceLike;
  readonly ASSETS: { fetch(request: Request): Promise<Response> };
  readonly OSHIETE_AUTH?: string;
  readonly OSHIETE_ACCESS_TEAM?: string;
  readonly OSHIETE_ACCESS_AUD?: string;
  readonly OSHIETE_ADMINS?: string;
  readonly OSHIETE_SESSION_SECRET?: string;
}

/** ASSETS の中のファイル（`html_handling: none`・`run_worker_first` なので、名前のとおりに取れる） */
const assetsOf = (binding: Env['ASSETS']): HostAssets => ({
  async get(name) {
    const res = await binding.fetch(new Request(`https://assets.invalid/${name}`));
    return res.ok ? res : undefined;
  },
});

let app: ReturnType<typeof createHostApp> | undefined;

const notConfigured = (what: string): Response =>
  new Response(`oshiete: ${what} が設定されていません。oshiete host deploy で設定してください。\n`, {
    status: 503,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });

export default {
  fetch(request: Request, env: Env): Promise<Response> | Response {
    const sessionSecret = env.OSHIETE_SESSION_SECRET;
    if (sessionSecret === undefined || sessionSecret.length < 16) return notConfigured('OSHIETE_SESSION_SECRET');
    if (env.ROOM === undefined) return notConfigured('ROOM（Durable Objects）');
    const clock = { now: () => new Date().toISOString() };
    app ??= createHostApp({
      repo: new D1HostRepository(env.DB),
      rooms: new DurableRoomPort(env.ROOM),
      clock,
      random: webRandom,
      assets: assetsOf(env.ASSETS),
      secrets: { admins: env.OSHIETE_ADMINS ?? '', sessionSecret },
      adminAuth: adminAuthSetting({
        auth: env.OSHIETE_AUTH,
        team: env.OSHIETE_ACCESS_TEAM,
        aud: env.OSHIETE_ACCESS_AUD,
        admins: env.OSHIETE_ADMINS,
      }),
      accessKeys: createAccessKeys({ nowMs: () => Date.now() }),
      guides: EMBEDDED_GUIDES,
      version: EMBEDDED_VERSION,
    });
    return app.fetch(request, env);
  },
};

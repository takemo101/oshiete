// Durable Object `RoomDurableObject`：1 アンケート 1 つの部屋（`idFromName(surveyId)`。SQLite バックエンド）。
// 規則は、shared のインメモリの部屋（`InMemoryRoomPort`）と同じもの。これは、保存（`ctx.storage`）と、Worker からの呼び出しの口だけを足す。
// SSE の購読者は、この DO が持つ（Worker は、ストリームを、そのまま中継する）。回答者の認証・公開の状態の検査は、Worker が先に済ませてある。
import { type Clock, InMemoryRoomPort, invariant, parseSurveyId, type RoomPort } from '../shared';
import { D1HostRepository, type D1Like } from './d1-repository';
import { type DurableStorageLike, StoragePersistence } from './room-storage';
import { parseRoomCall } from './room-wire';

export interface DurableStateLike {
  readonly storage: DurableStorageLike;
}

export interface RoomEnv {
  readonly DB: D1Like;
}

const lastEventIdOf = (header: string | null): number | undefined =>
  header !== null && /^\d{1,15}$/.test(header) ? Number(header) : undefined;

export class RoomDurableObject {
  private readonly room: RoomPort;

  /** `options` は、テストが、時計・ping の間隔を差し替えるため（Workers は、`state` と `env` だけを渡す） */
  constructor(
    state: DurableStateLike,
    env: RoomEnv,
    options: { readonly clock?: Clock; readonly pingMs?: number } = {},
  ) {
    this.room = new InMemoryRoomPort({
      repo: new D1HostRepository(env.DB),
      clock: options.clock ?? { now: () => new Date().toISOString() },
      persistence: new StoragePersistence(state.storage),
      pingMs: options.pingMs,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/events') {
      const id = parseSurveyId(url.searchParams.get('id'));
      const you = url.searchParams.get('you');
      invariant(id.ok && you !== null, '/events の id・you が正しくありません');
      const stream = await this.room.events(id.value, {
        lastEventId: lastEventIdOf(request.headers.get('last-event-id')),
        you,
      });
      return new Response(stream, {
        headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    if (request.method === 'POST' && url.pathname === '/call') {
      const call = parseRoomCall(await request.json());
      invariant(call.ok, `部屋への呼び出しが読めません: ${call.ok ? '' : call.errors.join(' ')}`);
      const c = call.value;
      switch (c.call) {
        case 'snapshot':
          return Response.json(await this.room.snapshot(c.id));
        case 'apply':
          return Response.json(await this.room.apply(c.id, c.who, c.ops, c.focus));
        case 'focus':
          await this.room.focus(c.id, c.who, c.qid);
          return Response.json({});
        case 'submit':
          return Response.json(await this.room.submit(c.id, c.who));
        case 'surveyChanged':
          await this.room.surveyChanged(c.id);
          return Response.json({});
      }
    }
    return new Response('見つかりません\n', { status: 404 });
  }
}

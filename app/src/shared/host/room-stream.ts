// 部屋の SSE：`event:`・`id:`（rev）・`data:`（JSON 1 行）。20 秒ごとに `: ping`。購読は、`RoomHub`（同じプロセスの部屋）。
// 参照のみ・閲覧禁止・削除（`closed`）で、ストリームを終える。クライアントが切れたら（cancel）、購読と時計を片づける。
import type { SurveyId } from '../ids';
import { ROOM_LIMITS, type RoomEvent, type RoomHub, type RoomStreamOptions } from './room';
import { presenceSignature } from './room-state';

/** 読み手が追いつかないとき、これ以上ためずに切る（再接続すれば、`Last-Event-ID` で追いつく） */
const BACKLOG_CHUNKS = 64;

const encoder = new TextEncoder();

/** 1 つのイベントの SSE の文字列。`rev`＝`id:` に出す値 */
function frame(event: RoomEvent, rev: number, you: string): string {
  const data = event.kind === 'snapshot' ? { ...event.snapshot, you } : event;
  return `event: ${event.kind}\nid: ${rev}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function roomEventStream(
  hub: RoomHub,
  id: SurveyId,
  opts: RoomStreamOptions,
  pingMs: number = ROOM_LIMITS.pingMs,
): ReadableStream<Uint8Array> {
  /** 購読と時計を片づける（読み手の cancel のときは、これだけ） */
  let release = (): void => {};
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let done = false;
      let ready = false;
      let ticking = false;
      let rev = opts.lastEventId ?? 0;
      let announced = '';
      let unsubscribe = (): void => {};
      const queued: RoomEvent[] = [];
      let timer: ReturnType<typeof setInterval> | undefined;

      release = () => {
        done = true;
        clearInterval(timer);
        unsubscribe();
      };
      const finish = (): void => {
        if (done) return;
        release();
        controller.close();
      };
      const abort = (fault: unknown): void => {
        if (done) return;
        release();
        controller.error(fault);
      };
      const write = (text: string): void => {
        if ((controller.desiredSize ?? 0) < -BACKLOG_CHUNKS) {
          finish();
          return;
        }
        controller.enqueue(encoder.encode(text));
      };
      const send = (event: RoomEvent): void => {
        if (done) return;
        if (!ready) {
          queued.push(event);
          return;
        }
        if (event.kind === 'snapshot' || event.kind === 'change' || event.kind === 'submitted') {
          rev = event.kind === 'snapshot' ? event.snapshot.rev : event.rev;
        }
        if (event.kind === 'presence') {
          const sig = presenceSignature(event.participants);
          if (sig === announced) return;
          announced = sig;
        }
        if (event.kind === 'snapshot') announced = presenceSignature(event.snapshot.participants);
        if (event.kind === 'change') announced = presenceSignature(event.participants);
        write(frame(event, rev, opts.you));
        if (event.kind === 'closed') finish();
      };

      try {
        const sub = await hub.subscribe(id, send, { lastEventId: opts.lastEventId });
        unsubscribe = sub.unsubscribe;
        if (done) {
          unsubscribe();
          return;
        }
        ready = true;
        for (const e of [...sub.initial, ...queued.splice(0)]) send(e);
      } catch (fault) {
        abort(fault);
        return;
      }

      // 生存の知らせ（`: ping`）のついでに、公開の状態（期限切れ）と、参加者の期限切れを見る
      timer = setInterval(() => {
        if (done || ticking) return;
        ticking = true;
        void (async () => {
          write(': ping\n\n');
          const message = await hub.closedMessage(id);
          if (message !== undefined) send({ kind: 'closed', message });
          else send({ kind: 'presence', participants: (await hub.snapshot(id)).participants });
        })()
          .catch(abort)
          .finally(() => {
            ticking = false;
          });
      }, pingMs);
    },
    cancel() {
      release();
    },
  });
}

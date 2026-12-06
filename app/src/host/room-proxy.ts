// Worker 側の `RoomPort`：呼び出しを、アンケートの Durable Object（`idFromName(surveyId)`）へ渡す。
// 認証・公開の状態の検査は、Worker（Hono のアプリ）が済ませたあとに、ここへ来る。
import {
  type HostError,
  invariant,
  type Participant,
  type Result,
  type RoomChange,
  type RoomOp,
  type RoomPort,
  type RoomSnapshot,
  type RoomStreamOptions,
  type SurveyId,
} from '../shared';
import { decodeChange, decodeSnapshot, decodeSubmit, type RoomCall } from './room-wire';

/** DO の名前空間（`env.ROOM`）のうち、使う部分 */
export interface DurableNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> };
}

const ORIGIN = 'https://room.internal';

export class DurableRoomPort implements RoomPort {
  constructor(private readonly rooms: DurableNamespaceLike) {}

  private stub(id: SurveyId): { fetch(input: string, init?: RequestInit): Promise<Response> } {
    return this.rooms.get(this.rooms.idFromName(id));
  }

  private async call(call: RoomCall): Promise<unknown> {
    const res = await this.stub(call.id).fetch(`${ORIGIN}/call`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(call),
    });
    // 保存先・DO の異常（Fault）。Hono のアプリが、500 にして、ログへ出す
    if (!res.ok) throw new Error(`部屋（Durable Object）が ${res.status} を返しました`);
    return res.json();
  }

  async snapshot(id: SurveyId): Promise<RoomSnapshot> {
    return decodeSnapshot(await this.call({ call: 'snapshot', id }));
  }

  async apply(
    id: SurveyId,
    who: Participant,
    ops: readonly RoomOp[],
    focus?: string | null,
  ): Promise<Result<RoomChange, HostError>> {
    return decodeChange(await this.call({ call: 'apply', id, who, ops, ...(focus !== undefined ? { focus } : {}) }));
  }

  async focus(id: SurveyId, who: Participant, qid: string | null): Promise<void> {
    await this.call({ call: 'focus', id, who, qid });
  }

  async submit(id: SurveyId, who: Participant): Promise<Result<RoomSnapshot, HostError>> {
    return decodeSubmit(await this.call({ call: 'submit', id, who }));
  }

  async surveyChanged(id: SurveyId): Promise<void> {
    await this.call({ call: 'surveyChanged', id });
  }

  async events(id: SurveyId, opts: RoomStreamOptions): Promise<ReadableStream<Uint8Array>> {
    const query = new URLSearchParams({ id, you: opts.you });
    const res = await this.stub(id).fetch(`${ORIGIN}/events?${query}`, {
      headers: opts.lastEventId === undefined ? {} : { 'last-event-id': String(opts.lastEventId) },
    });
    if (!res.ok) throw new Error(`部屋（Durable Object）が ${res.status} を返しました`);
    invariant(res.body !== null, '部屋のストリームに、本文がありません');
    return res.body;
  }
}

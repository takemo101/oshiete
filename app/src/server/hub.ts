// 画面（SSE を受けているブラウザ）への知らせ。サーバーのプロセスの中だけ：接続を持つのは、サーバーだけ（CLI は、HTTP の notify で頼む）。
import {
  type ClosedEvent,
  type Notifier,
  type ScreenEvent,
  type SessionId,
  type SessionRepository,
  type SurveyEvent,
  surveyPayload,
} from '../shared';

export type ScreenSend = (event: ScreenEvent, data: SurveyEvent | ClosedEvent) => void;

/** セッションごとの、SSE の購読者 */
export class ScreenHub {
  private readonly clients = new Map<SessionId, Set<ScreenSend>>();

  subscribe(id: SessionId, send: ScreenSend): () => void {
    const set = this.clients.get(id) ?? new Set<ScreenSend>();
    this.clients.set(id, set);
    set.add(send);
    return () => {
      set.delete(send);
      if (set.size === 0 && this.clients.get(id) === set) this.clients.delete(id);
    };
  }

  /** 購読者の数（セッションを省くと、全体） */
  size(id?: SessionId): number {
    if (id) return this.clients.get(id)?.size ?? 0;
    let n = 0;
    for (const set of this.clients.values()) n += set.size;
    return n;
  }

  /** 届けた購読者の数 */
  broadcast(id: SessionId, event: ScreenEvent, data: SurveyEvent | ClosedEvent): number {
    const set = this.clients.get(id);
    if (!set) return 0;
    for (const send of set) send(event, data);
    return set.size;
  }
}

/** いまのセッションの状態を読んで、画面へ流す（サーバーの中の Notifier。`POST notify` も、これを使う） */
export class ScreenPublisher implements Notifier {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly hub: ScreenHub,
  ) {}

  /** 流して、届けた購読者の数を返す */
  publish(id: SessionId, events: readonly ScreenEvent[]): number {
    const session = this.sessions.findById(id);
    if (session === undefined) return 0;
    let sent = 0;
    for (const event of events) {
      sent +=
        event === 'survey'
          ? this.hub.broadcast(id, 'survey', surveyPayload(session))
          : this.hub.broadcast(id, 'closed', { message: session.closed?.message ?? '' });
    }
    return sent;
  }

  async notify(id: SessionId, events: readonly ScreenEvent[]): Promise<boolean> {
    this.publish(id, events);
    return true;
  }
}

// ポートの偽物（Clock・Notifier）と、インメモリの依存の束。
import {
  type Clock,
  InMemorySessionLock,
  InMemorySessionRepository,
  type Notifier,
  parseSurveyId,
  type ScreenEvent,
  type SessionDeps,
  type SessionId,
} from '../../src/shared';

/** 呼ぶたびに 1 秒進む時計 */
export class StepClock implements Clock {
  private n = 0;

  constructor(private readonly start = Date.parse('2025-01-01T00:00:00.000Z')) {}

  now(): string {
    return new Date(this.start + this.n++ * 1000).toISOString();
  }
}

export class RecordingNotifier implements Notifier {
  readonly sent: { id: SessionId; events: readonly ScreenEvent[] }[] = [];

  constructor(private readonly reachable = true) {}

  async notify(id: SessionId, events: readonly ScreenEvent[]): Promise<boolean> {
    this.sent.push({ id, events });
    return this.reachable;
  }
}

export interface MemoryDeps extends SessionDeps {
  readonly sessions: InMemorySessionRepository;
  readonly notifier: RecordingNotifier;
}

export function memoryDeps(): MemoryDeps {
  return {
    sessions: new InMemorySessionRepository(),
    lock: new InMemorySessionLock(),
    clock: new StepClock(),
    notifier: new RecordingNotifier(),
  };
}

/** テスト用：検査を通った SessionId */
export function sessionId(name: string): SessionId {
  const r = parseSurveyId(name);
  if (!r.ok) throw new Error(`不正なセッション名: ${name}`);
  return r.value;
}

// インメモリの実装。テストと、ユースケースの試作に使う（FileSessionRepository と、同じ契約テストを通る）。
import type { SessionId, SessionLock, SessionRepository } from './ports';
import type { Session } from './session';

export class InMemorySessionRepository implements SessionRepository {
  private readonly sessions = new Map<SessionId, Session>();

  findById(id: SessionId): Session | undefined {
    return this.sessions.get(id);
  }

  store(session: Session): void {
    this.sessions.set(session.id, session);
  }
}

/** 同じキーの処理を、1 つずつ順に動かす（プロセスの中だけ） */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<void>>();

  run<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const result = prev.then(() => fn());
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }
}

export class InMemorySessionLock implements SessionLock {
  private readonly mutex = new KeyedMutex();

  exclusive<T>(id: SessionId, fn: () => Promise<T> | T): Promise<T> {
    return this.mutex.run(id, fn);
  }
}

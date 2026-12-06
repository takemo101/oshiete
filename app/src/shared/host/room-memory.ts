// `RoomPort` のインメモリの実装（Node の `host dev`・テスト）。Durable Object も、これを包んで、保存（`RoomPersistence`）だけを足す。
// 規則は room-state.ts（純粋）。ここは、保存・イベントの配り・1 部屋の書き込みの直列化・定義の取得・管理画面への書き写し（mirror）。
import type { SurveyId } from '../ids';
import { fail, ok, type Result } from '../result';
import type { Clock } from '../session';
import { KeyedMutex } from '../session';
import type { Survey } from '../survey';
import type { HostError } from './errors';
import { type Pid, ridOf } from './ids';
import type { HostRepository } from './ports';
import {
  type Participant,
  ROOM_LIMITS,
  type RoomChange,
  type RoomEvent,
  type RoomHub,
  type RoomOp,
  type RoomSnapshot,
  type RoomStreamOptions,
} from './room';
import { mirrorOf } from './room-mirror';
import { checkOps } from './room-ops';
import { type PersistedRoom, Room, type RoomPatch } from './room-state';
import { roomEventStream } from './room-stream';
import { surveyOf } from './stored-survey';
import { effectiveStatus, type StoredSurvey } from './types';

/** 部屋の保存（Durable Object の `ctx.storage`）。インメモリの実装では、なし（再起動で消える） */
export interface RoomPersistence {
  load(id: SurveyId): Promise<PersistedRoom | undefined>;
  /** 変わった質問と、`meta` */
  save(id: SurveyId, patch: RoomPatch): Promise<void>;
  /** アンケートが消えた */
  erase(id: SurveyId): Promise<void>;
}

export interface InMemoryRoomOptions {
  /** 定義の取得（検査・mirror）と、回答の書き写し先 */
  readonly repo: HostRepository;
  readonly clock: Clock;
  readonly persistence?: RoomPersistence;
  /** SSE の `: ping` の間隔（既定 20 秒。テストが、短くする） */
  readonly pingMs?: number;
}

/** 取得した定義を覚えておく時間（管理者の変更は、`surveyChanged` で、すぐ取り直す。これは、その知らせが届かなかったときの保険） */
const SURVEY_TTL_MS = 30_000;
/** 回数の記録が増えすぎたら、古い人を捨てる */
const RATE_SWEEP_SIZE = 1000;

interface Loaded {
  readonly stored: StoredSurvey;
  readonly survey: Survey;
  readonly loadedMs: number;
}

/** 参照のみ・閲覧禁止・期限切れなら、回答者に出す一言（公開停止のときだけ、管理者の一言）。公開中は undefined */
const closedMessageOf = (stored: StoredSurvey, now: string): string | undefined =>
  effectiveStatus(stored, now) === 'open' ? undefined : stored.status === 'closed' ? stored.closeMessage : '';

export class InMemoryRoomPort implements RoomHub {
  private readonly rooms = new Map<SurveyId, Promise<Room>>();
  private readonly surveys = new Map<SurveyId, Loaded>();
  private readonly listeners = new Map<SurveyId, Set<(e: RoomEvent) => void>>();
  private readonly calls = new Map<Pid, number[]>();
  private readonly mutex = new KeyedMutex();

  constructor(private readonly opts: InMemoryRoomOptions) {}

  private nowMs = (): number => Date.parse(this.opts.clock.now());

  private room(id: SurveyId): Promise<Room> {
    let room = this.rooms.get(id);
    if (room === undefined) {
      const created = (async () => {
        const persisted = await this.opts.persistence?.load(id);
        return new Room(this.opts.clock.now(), persisted);
      })();
      created.catch(() => this.rooms.delete(id));
      room = created;
      this.rooms.set(id, room);
    }
    return room;
  }

  private async loadSurvey(id: SurveyId): Promise<Loaded | undefined> {
    const have = this.surveys.get(id);
    if (have !== undefined && this.nowMs() - have.loadedMs < SURVEY_TTL_MS) return have;
    const stored = await this.opts.repo.getSurvey(id);
    if (stored === undefined) {
      this.surveys.delete(id);
      return undefined;
    }
    const loaded = { stored, survey: surveyOf(stored), loadedMs: this.nowMs() };
    this.surveys.set(id, loaded);
    return loaded;
  }

  private emit(id: SurveyId, event: RoomEvent): void {
    for (const listener of this.listeners.get(id) ?? []) listener(event);
  }

  /** 1 人（クッキー）あたり、10 秒に 30 回まで */
  private allow(pid: Pid): boolean {
    const nowMs = this.nowMs();
    const recent = (this.calls.get(pid) ?? []).filter((at) => nowMs - at < ROOM_LIMITS.rateWindowMs);
    const allowed = recent.length < ROOM_LIMITS.rateCalls;
    if (allowed) recent.push(nowMs);
    this.calls.set(pid, recent);
    if (this.calls.size > RATE_SWEEP_SIZE) {
      for (const [who, at] of this.calls) {
        if (at.every((t) => nowMs - t >= ROOM_LIMITS.rateWindowMs)) this.calls.delete(who);
      }
    }
    return allowed;
  }

  /** 管理画面・`pull`・CSV・集計が読む 1 件（`pid:"room"`）に、いまの回答を書き写す */
  private async mirror(loaded: Loaded, room: Room, now: string): Promise<void> {
    await this.opts.repo.putResponse(mirrorOf(loaded.stored, loaded.survey, room.snapshot(now)));
  }

  private announcePresence(id: SurveyId, room: Room, now: string): void {
    const participants = room.presenceIfChanged(now);
    if (participants !== undefined) this.emit(id, { kind: 'presence', participants });
  }

  async snapshot(id: SurveyId): Promise<RoomSnapshot> {
    return (await this.room(id)).snapshot(this.opts.clock.now());
  }

  async apply(
    id: SurveyId,
    who: Participant,
    ops: readonly RoomOp[],
    focus?: string | null,
  ): Promise<Result<RoomChange, HostError>> {
    if (!this.allow(who.pid)) return fail({ kind: 'throttled' });
    return this.mutex.run(id, async () => {
      const loaded = await this.loadSurvey(id);
      if (loaded === undefined) return fail({ kind: 'not-found' } as const);
      const room = await this.room(id);
      const now = this.opts.clock.now();
      const { accepted, rejected } = checkOps(loaded.survey, ops);
      if (focus !== undefined) room.setFocus(who, focus, now);
      const { changes, patch } = room.write(who, accepted, now);
      if (patch === undefined) {
        this.announcePresence(id, room, now);
      } else {
        await this.opts.persistence?.save(id, patch);
        this.emit(id, { kind: 'change', rev: room.currentRev, changes, participants: room.announce(now) });
        await this.mirror(loaded, room, now);
      }
      return ok({ rev: room.currentRev, applied: changes.map((c) => c.qid), rejected });
    });
  }

  async focus(id: SurveyId, who: Participant, qid: string | null): Promise<void> {
    const room = await this.room(id);
    const now = this.opts.clock.now();
    room.setFocus(who, qid, now);
    this.announcePresence(id, room, now);
  }

  async submit(id: SurveyId, who: Participant): Promise<Result<RoomSnapshot, HostError>> {
    return this.mutex.run(id, async () => {
      const loaded = await this.loadSurvey(id);
      if (loaded === undefined) return fail({ kind: 'not-found' } as const);
      const room = await this.room(id);
      const now = this.opts.clock.now();
      const patch = room.submit(who, now);
      await this.opts.persistence?.save(id, patch);
      this.emit(id, {
        kind: 'submitted',
        rev: room.currentRev,
        by: who.name,
        byPid: ridOf(who.pid),
        submittedAt: now,
      });
      this.announcePresence(id, room, now);
      await this.mirror(loaded, room, now);
      return ok(room.snapshot(now));
    });
  }

  async events(id: SurveyId, opts: RoomStreamOptions): Promise<ReadableStream<Uint8Array>> {
    return roomEventStream(this, id, opts, this.opts.pingMs);
  }

  async closedMessage(id: SurveyId): Promise<string | undefined> {
    const loaded = await this.loadSurvey(id);
    return loaded === undefined ? '' : closedMessageOf(loaded.stored, this.opts.clock.now());
  }

  async subscribe(
    id: SurveyId,
    listener: (event: RoomEvent) => void,
    resume: { readonly lastEventId?: number },
  ): Promise<{ readonly initial: readonly RoomEvent[]; unsubscribe(): void }> {
    const closed = await this.closedMessage(id);
    const room = await this.room(id);
    // ここから `listeners.add` まで、await がない：初期のイベントと購読の間に、変更を落とさない
    const now = this.opts.clock.now();
    const last = resume.lastEventId;
    const changes = last !== undefined && last < room.currentRev ? room.changesSince(last) : [];
    const initial: RoomEvent[] = [
      changes.length > 0
        ? { kind: 'change', rev: room.currentRev, changes, participants: room.participants(now) }
        : { kind: 'snapshot', snapshot: room.snapshot(now) },
    ];
    if (closed !== undefined) initial.push({ kind: 'closed', message: closed });
    const set = this.listeners.get(id) ?? new Set();
    this.listeners.set(id, set);
    set.add(listener);
    return { initial, unsubscribe: () => set.delete(listener) };
  }

  async surveyChanged(id: SurveyId): Promise<void> {
    await this.mutex.run(id, async () => {
      const hashBefore = this.surveys.get(id)?.stored.hash;
      this.surveys.delete(id);
      const loaded = await this.loadSurvey(id);
      if (loaded === undefined) {
        this.rooms.delete(id);
        await this.opts.persistence?.erase(id);
        this.emit(id, { kind: 'closed', message: '' });
        return;
      }
      if (loaded.stored.share !== 'collaborate') return;
      const now = this.opts.clock.now();
      const closed = closedMessageOf(loaded.stored, now);
      if (closed !== undefined) this.emit(id, { kind: 'closed', message: closed });
      // 定義が変わった（前の定義が分からないときも）：書き写した回答を、新しい定義で作り直す
      if (hashBefore !== loaded.stored.hash) {
        const room = await this.room(id);
        if (room.currentRev > 0) await this.mirror(loaded, room, now);
      }
    });
  }
}

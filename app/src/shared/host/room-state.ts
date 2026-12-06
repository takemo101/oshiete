// 部屋 1 つの状態と、その規則（純粋。時計・保存・購読者は、持たない）：rev・質問ごとの後勝ち・参加者の生存（30 秒）・提出。
// インメモリの実装（room-memory.ts）が、これに、保存・イベントの配り・公開の状態の検査を足す。Durable Object も、同じ規則（これ）を使う。
import type { AnswerEntry } from '../answers';
import { type Pid, ridOf } from './ids';
import {
  type Participant,
  type PresentParticipant,
  ROOM_LIMITS,
  type RoomAnswer,
  type RoomChangeItem,
  type RoomSnapshot,
} from './room';
import type { CheckedOp } from './room-ops';

/** 質問 1 つの、いまの状態。`entry: null`＝消された（再接続の差分で、消したことを伝えるために、残す） */
export interface Held {
  readonly entry: AnswerEntry | null;
  readonly by: string;
  readonly byPid: string;
  readonly at: string;
  readonly rev: number;
}

export interface RoomMeta {
  readonly rev: number;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly submittedBy: string | null;
  /** 書いた人（新しい順・名前の重複なし） */
  readonly contributors: readonly { readonly name: string; readonly at: string }[];
}

/** 保存するもの（参加者は、保存しない：入り直せば、また出る） */
export interface PersistedRoom {
  readonly meta: RoomMeta;
  readonly answers: Readonly<Record<string, Held>>;
}

/** 1 回の変更で、保存し直すもの（変わった質問だけ） */
export interface RoomPatch {
  readonly meta: RoomMeta;
  readonly answers: Readonly<Record<string, Held>>;
}

interface Presence {
  name: string;
  focus: string | null;
  lastSeenMs: number;
  lastSeen: string;
}

/** 参加者の一覧の署名（`lastSeen` は含めない：生存の知らせだけでは、変わらない） */
export const presenceSignature = (list: readonly PresentParticipant[]): string =>
  JSON.stringify(list.map((p) => [p.pid, p.name, p.focus]));

export class Room {
  private rev: number;
  private startedAt: string;
  private updatedAt: string;
  private submittedAt: string | null;
  private submittedBy: string | null;
  private contributors: { name: string; at: string }[];
  private readonly held = new Map<string, Held>();
  private readonly present = new Map<Pid, Presence>();
  /** 最後に配った参加者の署名 */
  private announced = '';

  constructor(now: string, persisted?: PersistedRoom) {
    const meta = persisted?.meta;
    this.rev = meta?.rev ?? 0;
    this.startedAt = meta?.startedAt ?? now;
    this.updatedAt = meta?.updatedAt ?? now;
    this.submittedAt = meta?.submittedAt ?? null;
    this.submittedBy = meta?.submittedBy ?? null;
    this.contributors = meta ? meta.contributors.map((c) => ({ ...c })) : [];
    for (const [qid, h] of Object.entries(persisted?.answers ?? {})) this.held.set(qid, h);
  }

  get currentRev(): number {
    return this.rev;
  }

  meta(): RoomMeta {
    return {
      rev: this.rev,
      startedAt: this.startedAt,
      updatedAt: this.updatedAt,
      submittedAt: this.submittedAt,
      submittedBy: this.submittedBy,
      contributors: this.contributors.map((c) => ({ ...c })),
    };
  }

  /** 参加者（30 秒以内に知らせがあった人）。入った順 */
  participants(now: string): PresentParticipant[] {
    const nowMs = Date.parse(now);
    const out: PresentParticipant[] = [];
    for (const [pid, p] of this.present) {
      if (nowMs - p.lastSeenMs >= ROOM_LIMITS.presenceMs) continue;
      out.push({ pid: ridOf(pid), name: p.name, focus: p.focus, lastSeen: p.lastSeen });
    }
    return out;
  }

  snapshot(now: string): RoomSnapshot {
    const answers: Record<string, RoomAnswer> = {};
    for (const [qid, h] of this.held) {
      if (h.entry !== null) answers[qid] = { entry: h.entry, by: h.by, byPid: h.byPid, at: h.at, rev: h.rev };
    }
    return {
      rev: this.rev,
      answers,
      participants: this.participants(now),
      contributors: this.contributors.map((c) => c.name),
      startedAt: this.startedAt,
      updatedAt: this.updatedAt,
      submittedAt: this.submittedAt,
      submittedBy: this.submittedBy,
    };
  }

  /** `rev` より新しい変更（消したものを含む）。質問ごとに、いまの状態だけ（途中の書き換えは、まとめる） */
  changesSince(rev: number): RoomChangeItem[] {
    const out: RoomChangeItem[] = [];
    for (const [qid, h] of this.held) {
      if (h.rev > rev) out.push({ qid, entry: h.entry, by: h.by, byPid: h.byPid, at: h.at });
    }
    return out;
  }

  /** 生存の知らせ（期限切れから戻った人は、入り直し：「編集中」は、消えている） */
  touch(who: Participant, now: string): void {
    const nowMs = Date.parse(now);
    this.forgetExpired(nowMs);
    const seen = this.present.get(who.pid);
    if (seen === undefined)
      this.present.set(who.pid, { name: who.name, focus: null, lastSeenMs: nowMs, lastSeen: now });
    else Object.assign(seen, { name: who.name, lastSeenMs: nowMs, lastSeen: now });
  }

  setFocus(who: Participant, qid: string | null, now: string): void {
    this.touch(who, now);
    const seen = this.present.get(who.pid);
    if (seen !== undefined) seen.focus = qid;
  }

  /** 参加者が、最後に配った（`announce`）ときから変わっていれば、その一覧。変わっていなければ undefined */
  presenceIfChanged(now: string): PresentParticipant[] | undefined {
    const list = this.participants(now);
    const sig = presenceSignature(list);
    if (sig === this.announced) return undefined;
    this.announced = sig;
    return list;
  }

  /** いまの参加者を、配ったことにする（`change` に載せるとき） */
  announce(now: string): PresentParticipant[] {
    const list = this.participants(now);
    this.announced = presenceSignature(list);
    return list;
  }

  /** 検査を通った変更を、順に書く（同じ質問が複数あれば、あとのものが残る）。1 つでもあれば、`rev` が 1 つ進む */
  write(
    who: Participant,
    ops: readonly CheckedOp[],
    now: string,
  ): { readonly changes: RoomChangeItem[]; readonly patch: RoomPatch | undefined } {
    this.touch(who, now);
    if (ops.length === 0) return { changes: [], patch: undefined };
    this.rev += 1;
    const byPid = ridOf(who.pid);
    const touched: Record<string, Held> = {};
    for (const op of ops) {
      const h: Held = { entry: op.entry, by: who.name, byPid, at: now, rev: this.rev };
      this.held.set(op.qid, h);
      touched[op.qid] = h;
    }
    this.updatedAt = now;
    this.bumpContributor(who.name, now);
    const changes = Object.entries(touched).map(([qid, h]) => ({
      qid,
      entry: h.entry,
      by: h.by,
      byPid: h.byPid,
      at: h.at,
    }));
    return { changes, patch: { meta: this.meta(), answers: touched } };
  }

  submit(who: Participant, now: string): RoomPatch {
    this.touch(who, now);
    this.submittedAt = now;
    this.submittedBy = who.name;
    this.updatedAt = now;
    return { meta: this.meta(), answers: {} };
  }

  private bumpContributor(name: string, at: string): void {
    this.contributors = [{ name, at }, ...this.contributors.filter((c) => c.name !== name)].slice(
      0,
      ROOM_LIMITS.contributorsMax,
    );
  }

  private forgetExpired(nowMs: number): void {
    for (const [pid, p] of this.present) {
      if (nowMs - p.lastSeenMs >= ROOM_LIMITS.presenceMs) this.present.delete(pid);
    }
  }
}

// Worker ⇄ Durable Object の内側の通信（JSON）。Worker が受け取った要求は、認証・公開の状態の検査のあと、これで部屋に渡る。
// 外には出ない（DO は、Worker のバインディングからだけ呼べる）が、プロセスを越えるので、受けるときは、境界として parse する。
import {
  ANSWERS_FORMAT,
  type AnswerEntry,
  fail,
  type HostError,
  invariant,
  ok,
  type Participant,
  type PresentParticipant,
  parseAnswersDoc,
  parsePid,
  parseSurveyId,
  type Result,
  type RoomAnswer,
  type RoomChange,
  type RoomOp,
  type RoomSnapshot,
  type SurveyId,
} from '../shared';
import { asList, isFiniteNumber, isInteger, isObject, isString } from '../shared/json';

export type RoomCall =
  | { readonly call: 'snapshot'; readonly id: SurveyId }
  | {
      readonly call: 'apply';
      readonly id: SurveyId;
      readonly who: Participant;
      readonly ops: readonly RoomOp[];
      readonly focus?: string | null;
    }
  | { readonly call: 'focus'; readonly id: SurveyId; readonly who: Participant; readonly qid: string | null }
  | { readonly call: 'submit'; readonly id: SurveyId; readonly who: Participant }
  | { readonly call: 'surveyChanged'; readonly id: SurveyId };

function whoOf(raw: unknown): Participant | undefined {
  if (!isObject(raw) || !isString(raw.name)) return undefined;
  const pid = parsePid(raw.pid);
  return pid.ok ? { pid: pid.value, name: raw.name } : undefined;
}

/** DO が受ける呼び出し（Worker が作った JSON）。読めなければ、失敗の文 */
export function parseRoomCall(raw: unknown): Result<RoomCall, string> {
  if (!isObject(raw)) return fail('本文が、オブジェクトではありません');
  const id = parseSurveyId(raw.id);
  if (!id.ok) return fail('id が正しくありません');
  if (raw.call === 'snapshot' || raw.call === 'surveyChanged') return ok({ call: raw.call, id: id.value });
  const who = whoOf(raw.who);
  if (who === undefined) return fail('who が正しくありません');
  if (raw.call === 'submit') return ok({ call: 'submit', id: id.value, who });
  if (raw.call === 'focus') {
    return raw.qid === null || isString(raw.qid)
      ? ok({ call: 'focus', id: id.value, who, qid: raw.qid })
      : fail('qid が正しくありません');
  }
  if (raw.call === 'apply') {
    const list = asList(raw.ops);
    if (list === null) return fail('ops が配列ではありません');
    const ops: RoomOp[] = [];
    for (const item of list) {
      if (!isObject(item) || !isString(item.qid)) return fail('ops の中身が正しくありません');
      ops.push({ qid: item.qid, entry: item.entry });
    }
    if (raw.focus !== undefined && raw.focus !== null && !isString(raw.focus)) return fail('focus が正しくありません');
    return ok({ call: 'apply', id: id.value, who, ops, ...(raw.focus !== undefined ? { focus: raw.focus } : {}) });
  }
  return fail('未知の call です');
}

/* ---------- 応答の読み取り（DO は、自分たちの実装：形が違えば、バグ） ---------- */

export const readText = (v: unknown, what: string): string => {
  invariant(isString(v), `部屋の応答: ${what} が文字列ではありません`);
  return v;
};
export const readInt = (v: unknown, what: string): number => {
  invariant(isInteger(v), `部屋の応答: ${what} が整数ではありません`);
  return v;
};
export const readTextOrNull = (v: unknown, what: string): string | null => (v === null ? null : readText(v, what));

export function decodeEntry(raw: unknown): AnswerEntry {
  const doc = parseAnswersDoc({ format: ANSWERS_FORMAT, answers: [raw] });
  const [entry] = doc.ok ? doc.value.answers : [];
  invariant(entry !== undefined, '部屋の応答: 回答（entry）が読めません');
  return entry;
}

function participantsOf(raw: unknown): PresentParticipant[] {
  const list = asList(raw);
  invariant(list !== null, '部屋の応答: participants が配列ではありません');
  return list.map((p) => {
    invariant(isObject(p), '部屋の応答: participant がオブジェクトではありません');
    return {
      pid: readText(p.pid, 'participant.pid'),
      name: readText(p.name, 'participant.name'),
      focus: readTextOrNull(p.focus, 'participant.focus'),
      lastSeen: readText(p.lastSeen, 'participant.lastSeen'),
    };
  });
}

export function decodeSnapshot(raw: unknown): RoomSnapshot {
  invariant(isObject(raw) && isObject(raw.answers), '部屋の応答: スナップショットが読めません');
  const answers: Record<string, RoomAnswer> = {};
  for (const [qid, a] of Object.entries(raw.answers)) {
    invariant(isObject(a), '部屋の応答: answers の中身が読めません');
    answers[qid] = {
      entry: decodeEntry(a.entry),
      by: readText(a.by, 'by'),
      byPid: readText(a.byPid, 'byPid'),
      at: readText(a.at, 'at'),
      rev: readInt(a.rev, 'rev'),
    };
  }
  const contributors = asList(raw.contributors);
  invariant(contributors !== null, '部屋の応答: contributors が配列ではありません');
  return {
    rev: readInt(raw.rev, 'rev'),
    answers,
    participants: participantsOf(raw.participants),
    contributors: contributors.map((c) => readText(c, 'contributor')),
    startedAt: readText(raw.startedAt, 'startedAt'),
    updatedAt: readText(raw.updatedAt, 'updatedAt'),
    submittedAt: readTextOrNull(raw.submittedAt, 'submittedAt'),
    submittedBy: readTextOrNull(raw.submittedBy, 'submittedBy'),
  };
}

/** `{ok:true, value}`／`{ok:false, errors}`（`HostError` は、`throttled`・`not-found` だけが、部屋から来る） */
function decodeResult<T>(raw: unknown, value: (v: unknown) => T): Result<T, HostError> {
  invariant(isObject(raw), '部屋の応答が、オブジェクトではありません');
  if (raw.ok === true) return ok(value(raw.value));
  const errors = asList(raw.errors);
  invariant(raw.ok === false && errors !== null, '部屋の応答: 失敗の形が読めません');
  return fail(
    ...errors.map((e): HostError => {
      invariant(isObject(e) && (e.kind === 'throttled' || e.kind === 'not-found'), '部屋の応答: 知らない失敗です');
      return { kind: e.kind };
    }),
  );
}

export function decodeChange(raw: unknown): Result<RoomChange, HostError> {
  return decodeResult(raw, (v) => {
    invariant(isObject(v), '部屋の応答: 変更の結果が読めません');
    const applied = asList(v.applied);
    const rejected = asList(v.rejected);
    invariant(applied !== null && rejected !== null, '部屋の応答: 変更の結果が読めません');
    invariant(isFiniteNumber(v.rev), '部屋の応答: rev が数ではありません');
    return {
      rev: v.rev,
      applied: applied.map((q) => readText(q, 'applied')),
      rejected: rejected.map((r) => {
        invariant(isObject(r), '部屋の応答: rejected が読めません');
        return { qid: readText(r.qid, 'rejected.qid'), reason: readText(r.reason, 'rejected.reason') };
      }),
    };
  });
}

export const decodeSubmit = (raw: unknown): Result<RoomSnapshot, HostError> => decodeResult(raw, decodeSnapshot);

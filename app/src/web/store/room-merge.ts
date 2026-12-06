// 共同回答：サーバーから届いた、ほかの人の更新を、回答シートに取り込む規則（純粋な関数）。
// - 質問ごとに、取り込んだ `rev` を覚え、同じ更新を 2 度取り込まない（自分の変更が、あとから戻ってきても、無視できる）。
// - 自分が触っている質問（テキスト欄に入力中・まだ送っていない変更がある）は、上書きしない：`pending` に置いて、画面が知らせる。
//   自分が送れば、自分の内容が残る（質問ごとの後勝ち）。
import type { Answer, AnswerSheet, Survey } from '../../shared';
import type { RoomItem, RoomSnapshot } from '../features/session/room-api';
import { answersFromEntries, entriesOf, sameEntry } from './room-entries';
import type { PendingRemote, RoomLink } from './state';

type Mergeable = Pick<RoomLink, 'you' | 'seen' | 'pending' | 'unsent' | 'focus' | 'typing'>;

export interface Settled {
  readonly sheet: AnswerSheet;
  readonly pending: Readonly<Record<string, PendingRemote>>;
}

export interface Merged extends Settled {
  readonly seen: Readonly<Record<string, number>>;
}

/** 自分が、いま、この質問を直している（入力中か、まだ送っていない変更がある） */
export const isEditing = (room: Pick<RoomLink, 'unsent' | 'focus' | 'typing'>, qid: string): boolean =>
  room.unsent.has(qid) || (room.typing && room.focus === qid);

function withAnswers(sheet: AnswerSheet, changes: ReadonlyMap<string, Answer | undefined>): AnswerSheet {
  if (changes.size === 0) return sheet;
  const answers = { ...sheet.answers };
  for (const [qid, answer] of changes) {
    if (answer === undefined) delete answers[qid];
    else answers[qid] = answer;
  }
  return { ...sheet, answers };
}

function without<T>(record: Readonly<Record<string, T>>, keys: Iterable<string>): Readonly<Record<string, T>> {
  const out = { ...record };
  for (const key of keys) delete out[key];
  return out;
}

/** 部屋の全体のうち、変わったもの：届いた回答と、（取り込み済みなのに）部屋から消えた回答 */
export function itemsOfSnapshot(
  survey: Survey,
  snapshot: RoomSnapshot,
  seen: Readonly<Record<string, number>>,
): RoomItem[] {
  const present = new Set<string>(snapshot.items.map((i) => i.qid));
  const removed: RoomItem[] = survey.questions
    .filter((q) => !present.has(q.id) && (seen[q.id] ?? snapshot.rev) < snapshot.rev)
    .map((q) => ({ qid: q.id, entry: null, by: '', byPid: '', at: snapshot.updatedAt ?? '', rev: snapshot.rev }));
  return [...snapshot.items, ...removed];
}

/** 届いた更新を、取り込む（`pending` と `seen` も、新しくする） */
export function mergeRoomItems(
  survey: Survey,
  sheet: AnswerSheet,
  room: Mergeable,
  items: readonly RoomItem[],
): Merged {
  const latest = new Map<string, RoomItem>();
  for (const item of items) {
    if (item.rev <= (room.seen[item.qid] ?? 0)) continue;
    const prev = latest.get(item.qid);
    if (!prev || item.rev >= prev.rev) latest.set(item.qid, item);
  }
  if (latest.size === 0) return { sheet, seen: room.seen, pending: room.pending };

  const seen = { ...room.seen };
  for (const item of latest.values()) seen[item.qid] = item.rev;

  // 自分の変更が戻ってきたものは、取り込まない（`seen` だけ進める）
  const remote = [...latest.values()].filter((i) => room.you === null || i.byPid !== room.you);
  const local = entriesOf(
    survey,
    sheet,
    remote.map((i) => i.qid),
  );
  const imported = answersFromEntries(
    survey,
    remote.flatMap((i) => (i.entry ? [i.entry] : [])),
  );

  const applied = new Map<string, Answer | undefined>();
  const settled: string[] = [];
  const pending: Record<string, PendingRemote> = { ...room.pending };
  for (const item of remote) {
    if (item.entry && imported.ignored.has(item.qid)) continue; // 定義にない・型が違う：取り込めない
    if (sameEntry(local.get(item.qid), item.entry)) {
      if ((pending[item.qid]?.rev ?? Infinity) <= item.rev) settled.push(item.qid);
      continue;
    }
    const answer = item.entry ? imported.answers.get(item.qid) : undefined;
    if (isEditing(room, item.qid)) pending[item.qid] = { by: item.by, rev: item.rev, answer };
    else {
      applied.set(item.qid, answer);
      settled.push(item.qid);
    }
  }
  return { sheet: withAnswers(sheet, applied), seen, pending: without(pending, settled) };
}

/** 触っていない質問の、取り込んでいない更新を、取り込む（自分の変更を送り終えた・入力をやめたとき） */
export function settlePending(
  sheet: AnswerSheet,
  room: Pick<RoomLink, 'pending' | 'unsent' | 'focus' | 'typing'>,
): Settled | null {
  const ready = Object.keys(room.pending).filter((qid) => !isEditing(room, qid));
  if (ready.length === 0) return null;
  const applied = new Map<string, Answer | undefined>(ready.map((qid) => [qid, room.pending[qid]?.answer]));
  return { sheet: withAnswers(sheet, applied), pending: without(room.pending, ready) };
}

/** 「反映する」：この質問の、取り込んでいない更新を、取り込む */
export function acceptPending(
  sheet: AnswerSheet,
  pending: Readonly<Record<string, PendingRemote>>,
  qid: string,
): Settled | null {
  const one = pending[qid];
  if (!one) return null;
  return { sheet: withAnswers(sheet, new Map([[qid, one.answer]])), pending: without(pending, [qid]) };
}

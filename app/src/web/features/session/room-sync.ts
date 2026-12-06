// 共同回答の同期：起動時に `GET room` を取り込み、SSE（`room/events`）で、ほかの人の変更・参加者・提出・終了を受ける。
// 自分の変更は、質問ごとに 0.4 秒まとめて（`POST room/ops`）、順に（同時には 1 つだけ）送る。送れなければ、画面の回答に残したまま、つながったら送り直す。
// 触っている質問（`focus`）は、変わったら、すぐ。生きていることは、10 秒ごとに知らせる（サーバーは 30 秒で「編集中」を消す）。
import type { QuestionId } from '../../../shared';
import { editable } from '../../store/derive';
import { entriesOf } from '../../store/room-entries';
import { ANONYMOUS } from '../../store/room-name';
import type { AppStore } from '../../store/state';
import { watchDeadline } from './deadline-watch';
import type { OpsRequest, RoomApi, RoomOp } from './room-api';

const OPS_DEBOUNCE_MS = 400;
const OPS_RETRY_MS = 3000;
const OPS_MAX = 50;
const FOCUS_DEBOUNCE_MS = 150;
const HEARTBEAT_MS = 10_000;

export async function startRoomSync(store: AppStore, api: RoomApi): Promise<() => void> {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** 0.4 秒たって、送る番になった質問（直した順） */
  const due = new Set<QuestionId>();
  let sending = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;

  const nameOf = () => store.getState().room?.name ?? ANONYMOUS;
  const focusOf = () => store.getState().room?.focus ?? null;

  const request = (batch: readonly QuestionId[]): { ops: RoomOp[]; skipped: QuestionId[] } => {
    const { survey, sheet } = store.getState();
    const entries = entriesOf(survey, sheet, batch);
    const ops: RoomOp[] = [];
    const skipped: QuestionId[] = [];
    for (const qid of batch) {
      const entry = entries.get(qid);
      if (entry === undefined)
        skipped.push(qid); // 条件で隠れている質問は、送らない
      else ops.push({ qid, entry });
    }
    return { ops, skipped };
  };

  const stopSending = () => {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    due.clear();
    clearTimeout(retryTimer);
  };

  const drain = async () => {
    if (sending) return;
    sending = true;
    try {
      while (due.size > 0 && editable(store.getState())) {
        const batch = [...due].slice(0, OPS_MAX);
        const sent = new Map(batch.map((qid) => [qid, store.getState().sheet.answers[qid]]));
        const { ops, skipped } = request(batch);
        const body: OpsRequest = { name: nameOf(), ops, focus: focusOf() };
        const acked =
          ops.length === 0
            ? { ok: true as const, value: { rev: store.getState().room?.rev ?? 0, settled: [] } }
            : await api.postOps(body);
        if (acked.ok) {
          store.getState().settleOps(sent, { rev: acked.value.rev, settled: [...acked.value.settled, ...skipped] });
          for (const qid of batch) if (store.getState().sheet.answers[qid] === sent.get(qid)) due.delete(qid);
        } else if (acked.errors.some((e) => e.kind === 'http' && e.status === 409)) {
          stopSending();
          await store.getState().learnClosed(); // 締め切り・公開停止：読み取り専用になる（送り直さない）
        } else {
          store.getState().setReachable(false);
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => void drain(), OPS_RETRY_MS); // つながったら、続きから、送り直す
          return;
        }
      }
    } finally {
      sending = false;
    }
  };

  const arm = (qid: string) => {
    clearTimeout(timers.get(qid));
    timers.set(
      qid,
      setTimeout(() => {
        timers.delete(qid);
        const question = store.getState().questions.get(qid);
        if (question) due.add(question.id);
        void drain();
      }, OPS_DEBOUNCE_MS),
    );
  };

  const reportFocus = async () => {
    const room = store.getState().room;
    if (!room || room.name === null || !editable(store.getState())) return;
    const sent = await api.postFocus(room.name, room.focus);
    if (!sent.ok && sent.errors.some((e) => e.kind === 'http' && e.status === 409))
      await store.getState().learnClosed();
  };

  const first = await api.fetchRoom();
  if (first.ok) store.getState().adoptRoom(first.value);
  else {
    console.warn('oshiete: 部屋の状態を取れません', first.errors);
    store.getState().setReachable(false);
  }

  const resync = async () => {
    const got = await api.fetchRoom();
    if (!got.ok) return;
    store.getState().setReachable(true);
    const link = store.getState().link;
    if (got.value.meta.closed && !link?.closed) store.getState().receiveClosed(got.value.meta.closeMessage);
  };
  const connection = api.connect({
    onOpen() {
      const link = store.getState().link;
      store.getState().setReconnecting(false);
      if (link?.reachable === false) void resync(); // つながらなかったあと：公開の状態を取り直す
      void drain(); // 切れている間の変更を、続きから送る
      void reportFocus();
    },
    onTrouble: () => store.getState().setReconnecting(true),
    onSnapshot: (snapshot) => store.getState().receiveRoomSnapshot(snapshot),
    onChange: (change) => store.getState().receiveRoomChange(change),
    onPresence: (participants) => store.getState().receiveRoomPresence(participants),
    onSubmitted: (submitted) => store.getState().receiveRoomSubmitted(submitted),
    onClosed(message) {
      store.getState().receiveClosed(message);
      connection.close(); // 終わった部屋：つなぎ直さない（「再接続中」を出し続けない）
    },
    onUnreadable: (detail) => console.error('oshiete: 部屋の知らせを読めません', detail),
  });

  const unsubscribe = store.subscribe((s, prev) => {
    const room = s.room;
    if (!room) return;
    for (const qid of room.unsent) {
      if (!prev.room?.unsent.has(qid) || s.sheet.answers[qid] !== prev.sheet.answers[qid]) arm(qid);
    }
    // 「反映する」で、自分の変更を捨てた質問は、送らない
    for (const [qid, timer] of timers) {
      if (room.unsent.has(qid)) continue;
      clearTimeout(timer);
      timers.delete(qid);
    }
    for (const qid of due) if (!room.unsent.has(qid)) due.delete(qid);
    if (room.focus !== prev.room?.focus || (room.name !== null && prev.room?.name === null)) {
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => void reportFocus(), FOCUS_DEBOUNCE_MS);
    }
  });
  const heartbeat = setInterval(() => void reportFocus(), HEARTBEAT_MS);
  const stopDeadline = watchDeadline(store);

  // ページを閉じるとき：まだ送っていない変更を、できるだけ、送る
  const onPageHide = () => {
    const room = store.getState().room;
    if (!room || room.unsent.size === 0 || !editable(store.getState())) return;
    const ids = [...room.unsent].flatMap((qid) => store.getState().questions.get(qid)?.id ?? []);
    void api.postOps({ name: nameOf(), ops: request(ids).ops, focus: null }, true);
  };
  addEventListener('pagehide', onPageHide);

  return () => {
    unsubscribe();
    stopDeadline();
    connection.close();
    stopSending();
    clearTimeout(focusTimer);
    clearInterval(heartbeat);
    removeEventListener('pagehide', onPageHide);
  };
}

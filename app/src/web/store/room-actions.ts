// 共同回答の操作（action factory）：部屋から届いたもの（全体・更新・参加者・提出）の取り込みと、カードのフォーカス・名前・競合の解決。
// 純粋な規則（質問ごとの後勝ち・取り込み済みの印）は room-merge.ts。ここは、状態への書き込みと、通知の順だけを持つ。
import { invariant } from '../../shared';
import type { NameStore } from '../persistence/participant-name';
import { deadlinePassed, editable } from './derive';
import type { Screen } from './navigation';
import { acceptPending, itemsOfSnapshot, mergeRoomItems } from './room-merge';
import { ANONYMOUS, participantName } from './room-name';
import type { AppActions, AppState, AppStoreState, HostLink, LinkState, Toast } from './state';

/** ストアの内側の道具（app-store.ts が渡す） */
export interface RoomActionContext {
  readonly get: () => AppStoreState;
  readonly set: (patch: Partial<AppState>) => void;
  readonly commit: (patch: Partial<AppState>) => void;
  readonly show: (screen: Screen, patch?: Partial<AppState>) => void;
  readonly withLink: (patch: Partial<LinkState>) => Partial<AppState>;
  readonly hostWith: (patch: Partial<HostLink>) => HostLink | null;
  readonly toast: (message: string, ms?: number) => Toast;
  readonly now: () => Date;
  /** 触っていない質問の、取り込んでいない更新を、取り込む */
  readonly settleRoom: () => void;
  readonly collab: { readonly names: NameStore } | null;
}

export type RoomActions = Pick<
  AppActions,
  | 'joinRoom'
  | 'adoptRoom'
  | 'receiveRoomSnapshot'
  | 'receiveRoomChange'
  | 'receiveRoomPresence'
  | 'receiveRoomSubmitted'
  | 'focusQuestion'
  | 'blurQuestion'
  | 'acceptRemote'
  | 'importIntoRoom'
  | 'settleOps'
>;

export function createRoomActions({
  get,
  set,
  commit,
  show,
  withLink,
  hostWith,
  toast,
  now,
  settleRoom,
  collab,
}: RoomActionContext): RoomActions {
  return {
    joinRoom(raw) {
      const room = get().room;
      invariant(room && collab, '共同回答でないのに、名前を決めようとしました');
      const name = participantName(raw);
      collab.names.save(name === ANONYMOUS ? '' : name);
      set({ room: { ...room, name } });
    },
    adoptRoom(view) {
      const s = get();
      const room = s.room;
      invariant(room, '共同回答でないのに、部屋の状態が届きました');
      const { meta, room: snapshot } = view;
      const merged = mergeRoomItems(view.survey, s.sheet, room, itemsOfSnapshot(view.survey, snapshot, {}));
      const host = meta.host;
      const passed = host !== null && deadlinePassed(host.deadline, now());
      const closed = meta.closed || passed || host?.expired === true;
      const submitted = snapshot.submittedAt !== null;
      commit({
        survey: view.survey,
        hash: view.hash ?? s.hash,
        sheet: {
          ...merged.sheet,
          startedAt: merged.sheet.startedAt ?? snapshot.startedAt,
          updatedAt: snapshot.updatedAt ?? merged.sheet.updatedAt,
          finished: submitted,
        },
        started: s.started || snapshot.items.length > 0, // 部屋の作成時刻（startedAt）は、「答え始めた」ではない
        room: {
          ...room,
          you: snapshot.you ?? room.you,
          participants: snapshot.participants,
          seen: merged.seen,
          pending: merged.pending,
          rev: snapshot.rev,
        },
        ...withLink({
          reachable: true,
          closed,
          closeMessage: meta.closeMessage,
          host: host
            ? hostWith({
                deadline: host.deadline,
                submitted,
                expired: host.expired || (passed && meta.closeMessage === ''),
              })
            : (s.link?.host ?? null),
        }),
      });
      show(get().link?.closed ? 'done' : 'intro');
    },
    receiveRoomSnapshot(snapshot) {
      const s = get();
      const room = s.room;
      invariant(room, '共同回答でないのに、部屋の状態が届きました');
      const merged = mergeRoomItems(s.survey, s.sheet, room, itemsOfSnapshot(s.survey, snapshot, room.seen));
      commit({
        ...(merged.sheet === s.sheet ? {} : { sheet: merged.sheet }),
        room: {
          ...room,
          you: snapshot.you ?? room.you,
          participants: snapshot.participants,
          seen: merged.seen,
          pending: merged.pending,
          rev: Math.max(room.rev, snapshot.rev),
        },
        ...withLink({ host: hostWith({ submitted: snapshot.submittedAt !== null }) }),
      });
    },
    receiveRoomChange(change) {
      const s = get();
      const room = s.room;
      invariant(room, '共同回答でないのに、部屋の変更が届きました');
      const merged = mergeRoomItems(s.survey, s.sheet, room, change.items);
      commit({
        ...(merged.sheet === s.sheet ? {} : { sheet: merged.sheet }),
        room: {
          ...room,
          participants: change.participants,
          seen: merged.seen,
          pending: merged.pending,
          rev: Math.max(room.rev, change.rev),
        },
      });
    },
    receiveRoomPresence(participants) {
      const room = get().room;
      invariant(room, '共同回答でないのに、参加者の知らせが届きました');
      set({ room: { ...room, participants } });
    },
    receiveRoomSubmitted(submitted) {
      const room = get().room;
      invariant(room, '共同回答でないのに、提出の知らせが届きました');
      commit(withLink({ host: hostWith({ submitted: true }) }));
      if (room.you === null || submitted.byPid !== room.you)
        set({ toast: toast(`${submitted.by || ANONYMOUS}さんが提出しました`) });
    },
    focusQuestion(qid, typing) {
      const room = get().room;
      if (!room || (room.focus === qid && room.typing === typing)) return;
      set({ room: { ...room, focus: qid, typing } }); // 同じカードの中で動いても、持っている更新は、取り込まない（「反映する」を、押せるように）
    },
    blurQuestion(qid) {
      const room = get().room;
      if (!room || room.focus !== qid) return;
      set({ room: { ...room, focus: null, typing: false } });
      settleRoom();
    },
    acceptRemote(qid) {
      const s = get();
      const room = s.room;
      const accepted = room ? acceptPending(s.sheet, room.pending, qid) : null;
      if (!room || !accepted) return;
      const unsent = new Set(room.unsent);
      unsent.delete(qid); // 取り込んだら、自分の（まだ送っていない）変更は、捨てる
      commit({ sheet: accepted.sheet, room: { ...room, pending: accepted.pending, unsent } });
    },
    importIntoRoom(answers) {
      const s = get();
      const room = s.room;
      invariant(room, '共同回答でないのに、回答ファイルを読み込もうとしました');
      if (!editable(s)) return;
      const at = now().toISOString();
      const next = { ...s.sheet.answers };
      const unsent = new Set(room.unsent);
      for (const [qid, answer] of answers) {
        const question = s.questions.get(qid);
        if (!question) continue;
        next[qid] = answer;
        unsent.add(question.id); // 送るのは room-sync（質問ごとに、0.4 秒まとめて）。自分の変更として、ほかの人の更新より後に残る
      }
      commit({
        sheet: { ...s.sheet, answers: next, updatedAt: at, startedAt: s.sheet.startedAt ?? at },
        room: { ...room, name: room.name ?? ANONYMOUS, unsent },
        started: true,
        dirty: false,
        fromReview: false,
      });
      set({ toast: toast(`回答ファイルを共有の回答に読み込みました（${answers.size} 問）`) });
      show('review');
    },
    settleOps(sent, ack) {
      const s = get();
      const room = s.room;
      invariant(room, '共同回答でないのに、変更の結果が届きました');
      const unsent = new Set(room.unsent);
      const seen = { ...room.seen };
      const pending = { ...room.pending };
      for (const [qid, answer] of sent) {
        if (!ack.settled.includes(qid)) continue;
        if (s.sheet.answers[qid] === answer) unsent.delete(qid); // あとから直していなければ、送り終えた
        seen[qid] = Math.max(seen[qid] ?? 0, ack.rev);
        if ((pending[qid]?.rev ?? Infinity) <= ack.rev) delete pending[qid]; // 自分の変更が、あと：自分の勝ち
      }
      set({ room: { ...room, unsent, seen, pending, rev: Math.max(room.rev, ack.rev) } });
      settleRoom();
      commit(withLink({ reachable: true }));
      set({ savedAt: now() });
    },
  };
}

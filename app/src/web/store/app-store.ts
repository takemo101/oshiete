// 画面の状態（zustand）。**素の setter は公開しない**：意図を表す操作（answer・pass・next・jumpTo・importSheet…）だけを公開して、
// 「値を選び直すと、わからないは外れる」「ページを移ると、警告は消える」などの規則を、操作の中で守る（docs/design-principles.md の 3）。
// 回答シート（AnswerSheet）は不変：操作のたびに、shared の関数が、新しい値を返す。
// 通信・保存は、ポート（SessionApi・ProgressStore）の向こう側。ここでは、fetch も localStorage も使わない。
// このファイルは配線：型は state.ts、決まる値は derive.ts、「次へ」の検査は page-check.ts、サーバーから届いたものの取り込みは live-merge.ts、復元は restore.ts。
import { createStore } from 'zustand/vanilla';
import {
  type Answer,
  type AnswerSheet,
  blockingProblemOf,
  emptySheet,
  invariant,
  problemOf,
  type QuestionId,
  withAnswer,
  withFinished,
  withPass,
  withRespondent,
} from '../../shared';
import { advancesOnPick } from './auto-advance';
import {
  bodyOf,
  canFinish,
  canSendToAi,
  canSubmit,
  deadlinePassed,
  derive,
  editable,
  isAi,
  isCommentOpen,
  isHost,
  otherStillChosen,
  unreadMessageIds,
} from './derive';
import { addedQuestions, arrivalOf, mergeSnapshot } from './live-merge';
import { currentPage, currentPageIndex, locatePage, type Screen } from './navigation';
import { checkPage } from './page-check';
import { restore } from './restore';
import { acceptPending, itemsOfSnapshot, mergeRoomItems, settlePending } from './room-merge';
import { ANONYMOUS, participantName } from './room-name';
import type {
  AppDeps,
  AppState,
  AppStore,
  AppStoreState,
  FocusRequest,
  FocusTarget,
  HostLink,
  LinkState,
  RoomLink,
  Toast,
} from './state';

const AUTO_ADVANCE_MS = 350;
const DEFAULT_TOAST_MS = 3600;

export function createAppStore(deps: AppDeps): AppStore {
  const now = deps.now ?? (() => new Date());
  const nowIso = () => now().toISOString();
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  let toastSeq = 0;
  let focusSeq = 0;

  const restored = restore(deps);
  const initialSheet = restored.sheet;
  const initialLink: LinkState | null =
    deps.api || deps.collab
      ? {
          reachable: true,
          reconnecting: false,
          waiting: false,
          closed: false,
          closeMessage: '',
          submitting: false,
          submitError: '',
          pendingMore: null,
          host: deps.host
            ? {
                respondent: deps.host.respondent ?? { kind: 'anonymous' },
                deadline: deps.host.deadline,
                submitted: false,
                expired: false,
              }
            : null,
        }
      : null;
  const rememberedName = deps.collab?.names.load() ?? null;
  const initialRoom: RoomLink | null = deps.collab
    ? {
        name: rememberedName === null ? null : participantName(rememberedName),
        you: null,
        participants: [],
        focus: null,
        typing: false,
        unsent: new Set(),
        seen: {},
        pending: {},
        rev: 0,
      }
    : null;

  const store = createStore<AppStoreState>()((set, get) => {
    const cancelAuto = () => {
      clearTimeout(autoTimer);
      autoTimer = undefined;
    };

    /** survey か sheet が変わるときは、決まる値も作り直す */
    const commit = (patch: Partial<AppState>) => {
      const s = get();
      const survey = patch.survey ?? s.survey;
      const sheet = patch.sheet ?? s.sheet;
      const sent = patch.sent ?? s.sent;
      const derived = patch.survey || patch.sheet || patch.sent ? derive(survey, sheet, sent) : {};
      set({ ...patch, ...derived });
    };

    const requestFocus = (target: FocusTarget = { kind: 'top' }): FocusRequest => ({ seq: ++focusSeq, target });
    /** 1 問ずつの画面は、ページの先頭へ。ほかは、その質問へ */
    const focusOn = (qid: QuestionId): FocusRequest =>
      requestFocus(get().survey.layout === 'question' ? { kind: 'top' } : { kind: 'question', id: qid });

    /** 画面を移る。警告・補足欄の開閉・一覧のドロワーは、リセットする */
    const show = (screen: Screen, patch: Partial<AppState> = {}) => {
      cancelAuto();
      const s = get();
      commit({
        screen,
        fromReview: screen === 'page' ? s.fromReview : false,
        errors: {},
        commentOpen: {},
        drawerOpen: false,
        focus: requestFocus(),
        ...(s.room ? { room: { ...s.room, focus: null, typing: false } } : {}), // ページが変わると、カードのフォーカスも外れる
        ...patch,
      });
      settleRoom();
      markSeen();
    };

    /** 開いたページの質問は、もう「新着」ではない */
    const markSeen = () => {
      const s = get();
      const page = s.screen === 'page' ? currentPage(s) : undefined;
      if (!page || s.fresh.size === 0) return;
      const fresh = new Set(s.fresh);
      const opened = page.questionIds.filter((id) => s.visible[id] && fresh.delete(id));
      if (opened.length > 0) set({ fresh });
    };

    const goPage = (index: number) => {
      const page = get().pages[index];
      if (!page) return show('review', { fromReview: false });
      show('page', { cur: page.questionIds[0] ?? null, active: null });
    };

    /** 1 問ずつの画面で、選んだら、350ms 後に次へ（途中の入力・補足を開いている・直後の別の選択では、行かない） */
    const scheduleAdvance = (qid: QuestionId) => {
      cancelAuto();
      const s = get();
      const q = s.questions.get(qid);
      if (s.survey.layout !== 'question' || s.fromReview || s.screen !== 'page' || !q || !advancesOnPick(q)) return;
      const a = s.sheet.answers[qid];
      if (!a || a.pass || problemOf(q, a) !== null || isCommentOpen(s, qid)) return;
      autoTimer = setTimeout(() => {
        autoTimer = undefined;
        if (get().screen === 'page') get().next();
      }, AUTO_ADVANCE_MS);
    };

    /** 共同回答：自分が直した質問を「未送信」にする（名前を決めていなければ、「匿名」で参加する） */
    const editedRoom = (qid: QuestionId): Partial<AppState> => {
      const room = get().room;
      return room ? { room: { ...room, name: room.name ?? ANONYMOUS, unsent: new Set(room.unsent).add(qid) } } : {};
    };

    /** 共同回答：触っていない質問の、取り込んでいない更新を、取り込む */
    const settleRoom = () => {
      const { sheet, room } = get();
      const settled = room ? settlePending(sheet, room) : null;
      if (room && settled) commit({ sheet: settled.sheet, room: { ...room, pending: settled.pending } });
    };

    /** 回答が変わった：警告を直し、保存・通信は、購読している側が行う */
    const answered = (qid: QuestionId, sheet: AnswerSheet, advance: boolean) => {
      cancelAuto();
      if (!editable(get())) return;
      const s = get();
      const q = s.questions.get(qid);
      let errors = s.errors;
      if (errors[qid] && q) {
        // 警告は、いまの理由に直す（直ったら、消す）
        const answer = sheet.answers[qid];
        const reason = blockingProblemOf(q, answer);
        const { [qid]: _cleared, ...rest } = errors;
        errors = reason === null ? rest : { ...rest, [qid]: reason };
      }
      commit({ sheet, dirty: true, errors, active: qid, ...editedRoom(qid) });
      if (advance) scheduleAdvance(qid);
    };

    const toast = (message: string, ms: number = DEFAULT_TOAST_MS): Toast => ({ id: ++toastSeq, message, ms });

    /** 回答を、これで置き換える（読み込み・やり直し・サーバーの状態） */
    const replaceSheet = (sheet: AnswerSheet, patch: Partial<AppState> = {}) => {
      cancelAuto();
      commit({ sheet, ...patch });
    };

    const withLink = (patch: Partial<LinkState>): Partial<AppState> => {
      const link = get().link;
      return link ? { link: { ...link, ...patch } } : {};
    };

    /** ホスト型の状態の一部を直したもの（AI モードは null のまま）。`withLink({ host: … })` に渡す */
    const hostWith = (patch: Partial<HostLink>): HostLink | null => {
      const host = get().link?.host;
      return host ? { ...host, ...patch } : null;
    };

    return {
      survey: deps.survey,
      hash: deps.hash,
      sheet: initialSheet,
      sent: restored.sent,
      ...derive(deps.survey, initialSheet, restored.sent),
      screen: 'intro',
      cur: restored.cur,
      active: null,
      started: restored.started,
      fromReview: false,
      errors: {},
      commentOpen: {},
      focus: { seq: 0, target: { kind: 'top' } },
      storageWritable: deps.storageWritable,
      savedAt: null,
      dirty: false,
      link: initialLink,
      room: initialRoom,
      fresh: new Set(),
      messages: [],
      dismissedMessage: deps.preferences.load().dismissedMessages[deps.survey.id] ?? null,
      toast: restored.notice ? toast(restored.notice, 6000) : null,
      overlay: null,
      outlineOpen: deps.preferences.load().outlineOpen,
      drawerOpen: false,

      setValue(qid, value) {
        const q = get().questions.get(qid);
        if (!q) return;
        const sheet = get().sheet;
        const patch: Partial<Answer> = otherStillChosen(q, value) ? { value } : { value, other: undefined };
        answered(qid, withAnswer(sheet, qid, patch, nowIso()), true);
      },
      setOther(qid, text) {
        answered(qid, withAnswer(get().sheet, qid, { other: text }, nowIso()), false);
      },
      patchAnswer(qid, patch) {
        answered(qid, withAnswer(get().sheet, qid, patch, nowIso()), false);
      },
      togglePass(qid, kind) {
        const sheet = get().sheet;
        const next = sheet.answers[qid]?.pass === kind ? null : kind;
        answered(qid, withPass(sheet, qid, next, nowIso()), false);
      },
      setRespondent(name) {
        commit({ sheet: { ...withRespondent(get().sheet, name), updatedAt: nowIso() } });
      },
      toggleComment(qid) {
        const s = get();
        commit({ commentOpen: { ...s.commentOpen, [qid]: !isCommentOpen(s, qid) } });
        cancelAuto();
      },

      start() {
        const s = get();
        if (!editable(s)) return show('done');
        const resumable = s.started || s.progress.answered > 0 || s.sheet.finished;
        const sheet = s.sheet.startedAt ? s.sheet : { ...s.sheet, startedAt: nowIso() };
        commit({ started: true, sheet });
        if (sheet.finished && resumable) return show('done');
        const index = s.cur ? locatePage(get().pages, s.survey, get().visible, s.cur) : 0;
        if (index < 0) return show('review');
        goPage(index);
      },
      back() {
        const s = get();
        if (!editable(s)) {
          if (s.screen === 'review') show('done');
        } else if (s.screen === 'page') {
          const index = currentPageIndex(s);
          commit({ fromReview: false });
          if (index <= 0) show('intro');
          else goPage(index - 1);
        } else if (s.screen === 'review') {
          if (s.link?.waiting) show('wait');
          else goPage(Math.max(currentPageIndex(s), 0));
        }
      },
      next() {
        cancelAuto();
        const s = get();
        const index = currentPageIndex(s);
        const page = s.pages[index];
        if (page) {
          const { errors, firstError, note } = checkPage(page, s);
          if (firstError) {
            commit({ errors, focus: requestFocus({ kind: 'control', id: firstError }) });
            return false;
          }
          commit({ errors: {} });
          if (note) set({ toast: toast(note) });
        }
        if (s.fromReview) show('review', { fromReview: false });
        else if (index + 1 < s.pages.length) goPage(index + 1);
        else show('review');
        return true;
      },
      goToReview() {
        show('review');
      },
      editQuestion(qid) {
        show('page', { fromReview: true, cur: qid, active: qid, focus: focusOn(qid) });
      },
      jumpTo(qid) {
        const s = get();
        if (!s.visible[qid]) return;
        // 見るだけのとき：その質問の回答（確認画面の行）へ
        if (!editable(s)) return show('review', { active: qid, focus: requestFocus({ kind: 'question', id: qid }) });
        const index = locatePage(s.pages, s.survey, s.visible, qid);
        if (index < 0) return;
        const fromElsewhere = s.screen !== 'page';
        const sheet = s.sheet.startedAt ? s.sheet : { ...s.sheet, startedAt: nowIso() };
        // 確認・待機・完了から来たときは、直したあと、確認に戻れる（レガシーの「この回答を直す」と同じ）
        const cameFromReview = fromElsewhere ? s.screen !== 'intro' : s.fromReview;
        show('page', { cur: qid, active: qid, started: true, sheet, fromReview: cameFromReview, focus: focusOn(qid) });
      },
      goToIntro() {
        show(editable(get()) ? 'intro' : 'done');
      },
      showWait() {
        show('wait');
      },
      finish() {
        const s = get();
        if (!canFinish(s)) return;
        commit({ sheet: withFinished(s.sheet, true) });
        show('done');
      },
      reopen() {
        commit({ sheet: withFinished(get().sheet, false) });
        show('review');
      },
      reset() {
        const sheet = { ...emptySheet(), updatedAt: nowIso() };
        replaceSheet(sheet, {
          started: false,
          cur: null,
          active: null,
          fromReview: false,
          dirty: false,
          ...withLink({ waiting: false }),
        });
        show('intro');
      },
      importSheet(sheet) {
        const at = nowIso();
        replaceSheet(
          { ...sheet, startedAt: sheet.startedAt ?? at, updatedAt: at, finished: false },
          { started: true, fromReview: false, dirty: false, ...withLink({ waiting: false }) },
        );
        const { progress } = get();
        set({ toast: toast(`回答を読み込みました（${progress.answered} / ${progress.total} 問）`) });
        show('review');
      },
      markExported() {
        set({ dirty: false });
      },

      recordSaved(at) {
        set({ savedAt: at });
      },
      recordStorageFault() {
        set({ storageWritable: false });
      },

      async submit() {
        const s = get();
        const api = deps.api;
        // 途中までも送れる（必須の未回答があっても）。送る内容（未送信の質問）がなければ、送らない
        if (!api || !isAi(s) || !canSendToAi(s)) return;
        const sheet = withFinished(s.sheet, canFinish(s));
        commit({ sheet, ...withLink({ submitting: true, submitError: '' }) });
        const sent = await api.submit(bodyOf(sheet));
        if (sent.ok) {
          commit({ sent: sheet.answers, ...withLink({ reachable: true, waiting: true, submitting: false }) });
          show('wait');
          return;
        }
        commit({
          sheet: withFinished(get().sheet, false),
          ...withLink({
            reachable: false,
            submitting: false,
            submitError: '送れませんでした。AI につながっているか確かめて、もう一度押してください。',
          }),
        });
      },
      async submitAnswers() {
        const s = get();
        const { api, collab } = deps;
        const send = collab
          ? () => collab.api.submit(s.room?.name ?? ANONYMOUS)
          : api
            ? () => api.submit(bodyOf(withFinished(s.sheet, true)))
            : null;
        if (!send || !isHost(s) || !canSubmit(s)) return;
        const sheet = withFinished(s.sheet, true);
        commit({ sheet, ...withLink({ submitting: true, submitError: '' }) });
        const sent = await send();
        if (sent.ok) {
          commit(withLink({ reachable: true, submitting: false, host: hostWith({ submitted: true }) }));
          show('done');
          return;
        }
        commit({ sheet: withFinished(get().sheet, false), ...withLink({ submitting: false }) });
        if (sent.errors.some((e) => e.kind === 'http' && e.status === 409)) {
          await get().learnClosed();
          return;
        }
        commit(
          withLink({
            reachable: false,
            submitError: '送れませんでした。ネットワークを確かめて、もう一度「完了」を押してください。',
          }),
        );
      },
      async learnClosed() {
        const { api, collab } = deps;
        invariant((api || collab) && isHost(get()), 'ホスト型でないのに、締め切りの知らせが来ました');
        const got = collab ? await collab.api.fetchRoom() : await api?.fetchState();
        get().receiveClosed(got?.ok ? got.value.meta.closeMessage : '');
      },
      async requestMore(question, count, prompt) {
        const api = deps.api;
        invariant(api && isAi(get()), 'AI モードでないのに、「別の案を見たい」の依頼が来ました');
        commit(withLink({ pendingMore: { question, count } }));
        const sent = await api.requestMore({ question, count, prompt, state: bodyOf(get().sheet) });
        if (!sent.ok) commit(withLink({ reachable: false, pendingMore: null }));
        return sent;
      },
      adoptServerSnapshot(snapshot) {
        const s = get();
        const { meta } = snapshot;
        const merged = mergeSnapshot(s, snapshot, deps.saved?.sent !== undefined);
        // ホスト型：管理者が閉じた（`meta.closed`）か、締め切りを過ぎたら、読み取り専用
        const host = meta.host;
        const passed = host !== null && deadlinePassed(host.deadline, now());
        const closed = meta.closed || passed || host?.expired === true;
        commit({
          survey: snapshot.survey,
          hash: snapshot.hash ?? s.hash,
          sheet: merged.sheet,
          sent: merged.sent,
          messages: meta.messages,
          started: s.started || snapshot.sheet.startedAt !== null,
          ...withLink({
            reachable: true,
            closed,
            closeMessage: meta.closeMessage,
            waiting: meta.waiting,
            pendingMore: meta.pendingMore,
            host: host
              ? hostWith({
                  deadline: host.deadline,
                  submitted: host.submitted,
                  expired: host.expired || (passed && meta.closeMessage === ''),
                })
              : null,
          }),
          toast: meta.notice ? toast(meta.notice, 6000) : s.toast,
        });
        const link = get().link;
        show(link?.closed ? 'done' : link?.waiting ? 'wait' : 'intro');
        return { keptLocal: merged.keptLocal };
      },
      receiveSurvey(update) {
        const s = get();
        const { meta } = update;
        const added = addedQuestions(s.survey, update.survey);
        const waitingScreen = s.screen === 'wait';
        commit({
          survey: update.survey,
          hash: update.hash ?? s.hash,
          sheet: withFinished(s.sheet, false),
          messages: meta ? meta.messages : s.messages,
          fresh: new Set([...s.fresh, ...added]),
          ...(waitingScreen ? { fromReview: false } : {}),
          ...withLink({
            waiting: meta ? meta.waiting : false,
            submitting: false,
            pendingMore: meta?.pendingMore ?? null,
          }),
        });
        const after = get();
        const arrival = arrivalOf({
          waitingScreen,
          before: s.survey,
          after: update.survey,
          added,
          visible: after.visible,
          latestMessageBefore: s.messages[0]?.id,
          latestMessageAfter: meta?.messages[0]?.id,
        });
        switch (arrival.kind) {
          case 'jump':
            // 返事を待っていた：新しい節の最初の質問へ
            set({ toast: toast(`AI から新しい質問が届きました（${arrival.arrived} 問）`) });
            show('page', {
              cur: arrival.target,
              active: arrival.target,
              fromReview: false,
              focus: focusOn(arrival.target),
            });
            break;
          case 'settled':
            // 新しい質問がなければ、メッセージ（パネル）を見せて、確認画面へ
            if (!after.link?.waiting) show('review');
            break;
          case 'notify-questions':
            // 回答の途中：勝手にページを移さない。知らせて、左の一覧に「新着」の印
            set({ toast: toast(`AI から新しい質問が届きました（${arrival.arrived} 問）`) });
            break;
          case 'notify-message':
            set({ toast: toast('AI からメッセージが届きました（右上のベルから読めます）') });
            break;
          case 'quiet':
            break;
        }
        if (meta?.notice) set({ toast: toast(meta.notice, 6000) });
        markSeen();
      },
      receiveClosed(message) {
        const link = get().link;
        if (link?.closed && !message) return;
        const closeMessage = message || link?.closeMessage || '';
        // 管理者の一言がなく、締め切りを過ぎていれば、期限切れ
        const expired = closeMessage === '' && deadlinePassed(link?.host?.deadline ?? null, now());
        commit(withLink({ closed: true, closeMessage, waiting: false, host: hostWith({ expired }) }));
        show('done');
      },
      setReachable(reachable) {
        commit(withLink({ reachable }));
      },
      setReconnecting(reconnecting) {
        commit(withLink({ reconnecting }));
      },
      resync(snapshot) {
        const { link, hash, messages } = get();
        if (!link) return;
        if (snapshot.meta.closed && !link.closed) get().receiveClosed(snapshot.meta.closeMessage);
        else if (
          (link.waiting && !snapshot.meta.waiting) ||
          (snapshot.hash !== null && snapshot.hash !== hash) ||
          snapshot.meta.messages[0]?.id !== messages[0]?.id
        ) {
          get().receiveSurvey({ survey: snapshot.survey, hash: snapshot.hash, meta: snapshot.meta });
        }
      },

      joinRoom(raw) {
        const room = get().room;
        invariant(room && deps.collab, '共同回答でないのに、名前を決めようとしました');
        const name = participantName(raw);
        deps.collab.names.save(name === ANONYMOUS ? '' : name);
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

      notify(message, ms) {
        set({ toast: toast(message, ms) });
      },
      dismissToast(id) {
        if (get().toast?.id === id) set({ toast: null });
      },
      confirm(spec) {
        const { promise, resolve } = Promise.withResolvers<boolean>();
        set({ overlay: { kind: 'confirm', ...spec, resolve } });
        return promise;
      },
      alert(title, lines) {
        const { promise, resolve } = Promise.withResolvers<void>();
        set({ overlay: { kind: 'alert', title, lines, resolve } });
        return promise;
      },
      openExport() {
        set({ overlay: { kind: 'export' } });
      },
      openConversation() {
        const { messages, dismissedMessage } = get();
        set({ overlay: { kind: 'conversation', unread: unreadMessageIds(messages, dismissedMessage) } });
        const latest = messages[0];
        if (!latest || latest.id === dismissedMessage) return;
        // いちばん新しいメッセージを、既読にして、次の起動でも覚える
        set({ dismissedMessage: latest.id });
        const prefs = deps.preferences.load();
        deps.preferences.save({
          ...prefs,
          dismissedMessages: { ...prefs.dismissedMessages, [get().survey.id]: latest.id },
        });
      },
      settleOverlay(ok = false) {
        const overlay = get().overlay;
        set({ overlay: null });
        if (overlay?.kind === 'confirm') overlay.resolve(ok);
        else if (overlay?.kind === 'alert') overlay.resolve();
      },
      toggleSidebar() {
        const outlineOpen = !get().outlineOpen;
        set({ outlineOpen });
        deps.preferences.save({ ...deps.preferences.load(), outlineOpen });
      },
      openDrawer() {
        set({ drawerOpen: true });
      },
      closeDrawer() {
        set({ drawerOpen: false });
      },
    };
  });
  return store;
}

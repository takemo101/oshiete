// サーバーとの同期（AI モード・ホスト型）：起動時に `GET state` を正として取り込み、回答が変わったら 500ms 後に `PUT state`。
// AI モードは、SSE で「新しい質問」「終了」を受ける（切れたら再接続を知らせ、つながったら取りこぼしを取り込む）。
// ホスト型は、SSE を持たない：締め切りの時刻に、読み取り専用にして、`409 closed` を受けたら、状態を取り直す。
import { bodyOf, editable, isHost } from '../../store/derive';
import type { AppStore } from '../../store/state';
import type { SessionApi } from './api';
import { watchDeadline } from './deadline-watch';

const PUSH_DEBOUNCE_MS = 500;
const PUSH_RETRY_MS = 5000;

export async function startLiveSync(store: AppStore, api: SessionApi): Promise<() => void> {
  let pushTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** まだ、サーバーへ送っていない変更がある（予約で立ち、送れたら降りる。ページを閉じるときは、これを見る） */
  let unsent = false;

  const push = async (keepalive = false) => {
    clearTimeout(pushTimer);
    unsent = false;
    if (!editable(store.getState())) return; // AI が終えたあとは、サーバーが回答を受け取らない
    const sent = await api.putState(bodyOf(store.getState().sheet), keepalive);
    if (sent.ok) {
      store.getState().setReachable(true);
      store.getState().recordSaved(new Date());
    } else if (isHost(store.getState()) && sent.errors.some((e) => e.kind === 'http' && e.status === 409)) {
      await store.getState().learnClosed(); // 締め切り・公開停止：読み取り専用になる（送り直さない）
    } else {
      unsent = true;
      store.getState().setReachable(false);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void push(), PUSH_RETRY_MS);
    }
  };
  const schedulePush = () => {
    unsent = true;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void push(), PUSH_DEBOUNCE_MS);
  };

  const first = await api.fetchState();
  if (first.ok) {
    if (store.getState().adoptServerSnapshot(first.value).keptLocal) schedulePush();
  } else {
    console.warn('oshiete: サーバーの状態を取れません', first.errors);
    store.getState().setReachable(false);
  }

  const resync = async () => {
    const got = await api.fetchState();
    if (!got.ok) return;
    store.getState().setReachable(true);
    store.getState().resync(got.value);
  };
  const connection = api.connect({
    onOpen() {
      const link = store.getState().link;
      store.getState().setReconnecting(false);
      // 切れていた・最初につながらなかったあとは、取りこぼし（新しい質問・メッセージ・終了）を取り込む
      if (link?.reconnecting || link?.reachable === false) void resync();
    },
    onTrouble: () => store.getState().setReconnecting(true),
    onSurvey: (update) => store.getState().receiveSurvey(update),
    onUnreadable(detail) {
      console.error('oshiete: 新しい定義を読めません', detail);
      store.getState().notify('AI から届いた質問を読み込めませんでした');
    },
    onClosed: (message) => store.getState().receiveClosed(message),
  });

  const stopDeadline = isHost(store.getState()) ? watchDeadline(store) : () => {};
  const unsubscribe = store.subscribe((s, prev) => {
    if (s.sheet.answers !== prev.sheet.answers || s.sheet.respondent !== prev.sheet.respondent) schedulePush();
  });
  const onPageHide = () => {
    if (unsent) void push(true);
  };
  addEventListener('pagehide', onPageHide);

  return () => {
    unsubscribe();
    stopDeadline();
    connection.close();
    clearTimeout(pushTimer);
    clearTimeout(retryTimer);
    removeEventListener('pagehide', onPageHide);
  };
}

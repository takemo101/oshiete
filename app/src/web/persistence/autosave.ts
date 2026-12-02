// 回答の自動保存（ブラウザ）：回答が変わったら 300ms 後、ページを移ったら、すぐ。閉じる・隠れるときにも、保存する。
// 保存できなければ（Fault）、ストアに知らせる。画面が、警告を出す。閉じる前に、保存も書き出しもできていなければ、確認を求める。
import { hasAnyAnswer } from '../../shared';
import type { AppStore } from '../store/state';
import type { ProgressStore } from './progress-store';

const DEBOUNCE_MS = 300;

export function startAutosave(store: AppStore, progress: ProgressStore): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const save = () => {
    clearTimeout(timer);
    const s = store.getState();
    if (!s.storageWritable) return;
    const saved = progress.save(s.survey.id, {
      hash: s.hash,
      sheet: s.sheet,
      last: s.cur,
      started: s.started,
      fromReview: s.fromReview,
      ...(s.link ? { sent: s.sent } : {}),
    });
    if (saved) s.recordSaved(new Date());
    else s.recordStorageFault();
  };

  const unsubscribe = store.subscribe((s, prev) => {
    if (s.sheet !== prev.sheet || s.started !== prev.started || s.sent !== prev.sent) {
      clearTimeout(timer);
      timer = setTimeout(save, DEBOUNCE_MS);
    }
    if (s.screen !== prev.screen || s.cur !== prev.cur || s.hash !== prev.hash) save();
  });

  const onHidden = () => {
    if (document.visibilityState === 'hidden') save();
  };
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    save();
    const s = store.getState();
    const unsafe = !s.storageWritable && !s.link?.reachable && s.dirty && hasAnyAnswer(s.sheet);
    if (unsafe) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  addEventListener('beforeunload', onBeforeUnload);
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', onHidden);

  return () => {
    unsubscribe();
    clearTimeout(timer);
    removeEventListener('beforeunload', onBeforeUnload);
    removeEventListener('pagehide', save);
    document.removeEventListener('visibilitychange', onHidden);
  };
}

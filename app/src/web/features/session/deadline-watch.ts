// ホスト型：締め切りの時刻になったら、読み取り専用にする（開いたままの画面でも、受け付けが終わったと分かる）。
import type { AppStore } from '../../store/state';

/** setTimeout の上限（約 24.8 日）。これより先の締め切りは、上限ごとに、待ち直す */
const MAX_DELAY_MS = 2 ** 31 - 1;

export function watchDeadline(store: AppStore): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    const link = store.getState().link;
    const deadline = link?.host?.deadline;
    if (!deadline || link.closed) return;
    const at = Date.parse(deadline);
    if (Number.isNaN(at)) return;
    const wait = at - Date.now();
    if (wait <= 0) return store.getState().receiveClosed('');
    timer = setTimeout(arm, Math.min(wait, MAX_DELAY_MS));
  };
  arm();
  return () => clearTimeout(timer);
}

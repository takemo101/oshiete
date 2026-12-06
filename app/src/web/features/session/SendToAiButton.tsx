// ヘッダの「AI に送る（未送信 n 問）」：AI モードでは、どの画面でも押せる。途中まででも、必須が残っていても送れる。送る内容がなければ押せない。
import { useApp, useAppStore } from '../../store/context';
import { canSendToAi } from '../../store/derive';

export function SendToAiButton() {
  const store = useAppStore();
  const unsent = useApp((s) => s.unsent.length);
  const submittable = useApp(canSendToAi);
  const submitting = useApp((s) => s.link?.submitting === true);
  return (
    <button
      type="button"
      className="btn primary sm hd-send"
      disabled={!submittable}
      aria-busy={submitting || undefined}
      onClick={() => void store.getState().submit()}
    >
      {submitting ? (
        '送っています…'
      ) : (
        <>
          AI に送る
          {unsent > 0 ? <span className="hd-send-n">（未送信 {unsent} 問）</span> : null}
        </>
      )}
    </button>
  );
}

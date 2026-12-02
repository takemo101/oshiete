// 待機（AI モード）：「AI に送る」のあと、AI の次の質問を待つ。これまでの回答は、見られる・書き出せる。
import { useAppStore } from '../../store/context';

export function WaitScreen() {
  const store = useAppStore();
  return (
    <div className="wait">
      <div className="spinner" aria-hidden="true" />
      <h1 className="screen-title" tabIndex={-1} data-focus="" aria-live="polite">
        AI が次の質問を考えています…
      </h1>
      <p className="lead">
        送った回答は保存されています。次の質問が届くと、自動で表示されます。このまま、お待ちください。
      </p>
      <p className="hint">AI が気づかないときは、AI に「送りました」と伝えてください。</p>
      <div className="actions">
        <button type="button" className="btn outline" onClick={() => store.getState().goToReview()}>
          これまでの回答を見る
        </button>
        <button type="button" className="btn outline" onClick={() => store.getState().openExport()}>
          回答を書き出す
        </button>
      </div>
    </div>
  );
}

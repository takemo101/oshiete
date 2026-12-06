// フッタ：戻る・（ページの位置）・次へ（確認画面では、完了（ホスト型は、提出）／AI に送る）。

import { useApp, useAppStore } from '../../store/context';
import { canFinish, canSendToAi, canSubmit, editable, isAi, isHost } from '../../store/derive';
import { currentPageIndex } from '../../store/navigation';

export function Footer() {
  const store = useAppStore();
  const screen = useApp((s) => s.screen);
  const layout = useApp((s) => s.survey.layout);
  const pageCount = useApp((s) => s.pages.length);
  const index = useApp(currentPageIndex);
  const fromReview = useApp((s) => s.fromReview);
  const finishable = useApp(canFinish);
  const sendable = useApp(canSendToAi);
  const submittable = useApp(canSubmit);
  const ai = useApp(isAi);
  const host = useApp(isHost);
  const link = useApp((s) => s.link);
  const canEdit = useApp(editable);

  if (screen !== 'page' && screen !== 'review') return null;
  const readOnly = !canEdit; // 見るだけ（AI が終えたあと）：完了画面へ戻るだけ
  const waiting = link?.waiting === true;
  const submitting = link?.submitting === true;

  let back: string;
  let next: string;
  let mid = '';
  let nextDisabled = false;
  if (screen === 'page') {
    const last = index >= pageCount - 1;
    back = index <= 0 ? '最初の画面へ' : '戻る';
    next = fromReview ? '確認に戻る' : last ? '確認へ' : '次へ';
    mid = layout === 'all' || pageCount < 2 ? '' : `${index + 1} / ${pageCount}`;
  } else {
    back = readOnly ? '戻る' : waiting ? '待機画面へ' : '回答を直す';
    if (readOnly) next = '';
    else if (waiting) next = '待機画面に戻る';
    else {
      next = submitting ? '送っています…' : ai ? 'AI に送る' : '完了';
      nextDisabled = ai ? !sendable : host ? !submittable : !finishable;
    }
  }

  const onNext = () => {
    const s = store.getState();
    if (screen === 'page') s.next();
    else if (waiting) s.showWait();
    else if (ai) void s.submit();
    else if (host) void s.submitAnswers();
    else s.finish();
  };
  return (
    <footer className="ft">
      <div className="ft-in">
        <button type="button" className="btn ghost lg" onClick={() => store.getState().back()}>
          {back}
        </button>
        <span className="ft-mid">{mid}</span>
        {readOnly ? null : (
          <button
            type="button"
            className="btn primary lg"
            id="btn-next"
            disabled={nextDisabled}
            aria-busy={submitting || undefined}
            onClick={onNext}
          >
            {next}
          </button>
        )}
      </div>
    </footer>
  );
}

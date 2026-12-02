// 導入：題・説明・所要時間・質問数・保存の説明・「はじめる」（途中なら「続きから」）。
import { estimateMinutes } from '../../../shared';
import { Md } from '../../markdown/Md';
import { useApp, useAppStore } from '../../store/context';
import { LockIcon } from '../chrome/icons';
import { usePickAnswersFile } from '../export/import-file';
import { confirmReset } from './confirm-reset';

export function IntroScreen() {
  const store = useAppStore();
  const survey = useApp((s) => s.survey);
  const progress = useApp((s) => s.progress);
  const resumable = useApp((s) => s.started || s.progress.answered > 0 || s.sheet.finished);
  const live = useApp((s) => s.link !== null);
  const pickFile = usePickAnswersFile();

  const conditional = survey.questions.some((q) => q.showIf) || survey.sections.some((s) => s.showIf);
  const privacy = live
    ? '回答は、このパソコンの中のサーバーに保存されます。「AI に送る」を押すまで、AI には渡りません。'
    : '回答はこの端末のブラウザにだけ保存され、どこにも自動送信されません。';
  return (
    <div className="intro">
      <h1 className="intro-title" tabIndex={-1} data-focus="">
        {survey.title}
      </h1>
      {survey.description ? <Md src={survey.description} className="intro-desc" /> : null}
      <ul className="facts">
        <li>
          <span className="f-k">所要時間</span>
          <span>約 {estimateMinutes(survey)} 分</span>
        </li>
        <li>
          <span className="f-k">質問</span>
          <span>
            全 {progress.total} 問{conditional ? '（答えによって変わります）' : ''}
          </span>
        </li>
        {survey.questions.some((q) => q.required) ? (
          <li className="f-k">
            <span aria-hidden="true">*</span> は、必須の質問です
          </li>
        ) : null}
      </ul>
      {resumable ? (
        <p className="resume">
          途中まで答えています（{progress.answered} / {progress.total} 問）
        </p>
      ) : null}
      <p className="privacy">
        <LockIcon />
        <span>{privacy}</span>
      </p>
      <div className="actions">
        <button type="button" className="btn primary xl" id="btn-start" onClick={() => store.getState().start()}>
          {resumable ? `続きから（${progress.answered} / ${progress.total} 問）` : 'はじめる'}
        </button>
        {resumable ? (
          <button type="button" className="btn ghost" onClick={() => void confirmReset(store)}>
            最初からやり直す
          </button>
        ) : null}
      </div>
      <p className="alt">
        <button type="button" className="link-btn" onClick={pickFile}>
          回答ファイルを読み込む
        </button>
      </p>
    </div>
  );
}

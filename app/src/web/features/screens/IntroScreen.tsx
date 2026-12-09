// 導入：題・説明・所要時間・質問数・保存の説明・「はじめる」（途中なら「続きから」）。
import { estimateMinutes } from '../../../shared';
import { Md } from '../../markdown/Md';
import { useApp, useAppStore } from '../../store/context';
import { canReset, deadlineAt, editable, inviteeName, isAi, isCollaborative, isHost } from '../../store/derive';
import { LockIcon } from '../chrome/icons';
import { usePickAnswersFile } from '../export/import-file';
import { NameCard, useNameDraft } from '../room/NameCard';
import { confirmReset } from './confirm-reset';

/** 記名（招待）の案内：名前（`<strong>`）の後ろに続ける。URL が本人専用であることは、ここだけで言う */
const INVITEE_NOTICE =
  'さんとして回答しています。この URL は、あなた専用です。ほかの人に教えないでください。回答は、お名前と結びついて記録されます。途中の回答は自動で保存され、最後に「完了」を押すと、提出になります。';

export function IntroScreen() {
  const store = useAppStore();
  const survey = useApp((s) => s.survey);
  const progress = useApp((s) => s.progress);
  const resumable = useApp((s) => s.started || s.progress.answered > 0 || s.sheet.finished);
  const ai = useApp(isAi);
  const host = useApp(isHost);
  const deadline = useApp(deadlineAt);
  const invitee = useApp(inviteeName);
  const submitted = useApp((s) => s.link?.host?.submitted === true);
  const pickFile = usePickAnswersFile();
  const collaborative = useApp(isCollaborative);
  const canEdit = useApp(editable);
  const canRestart = useApp(canReset);
  const [name, setName, commitName] = useNameDraft();

  const conditional = survey.questions.some((q) => q.showIf) || survey.sections.some((s) => s.showIf);
  const privacy = ai
    ? '回答は、このパソコンの中のサーバーに保存されます。「AI に送る」を押すまで、AI には渡りません。'
    : collaborative
      ? '回答は、参加している全員で、1 つを共有します。入力は、すぐに、ほかの人にも見えます（自動で保存されます）。最後に「完了」を押すと、提出になります。'
      : host
        ? '回答は、匿名で、このアンケートのサーバーに保存されます（途中の回答も、自動で保存されます）。最後に「完了」を押すと、提出になります。'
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
        {deadline ? (
          <li>
            <span className="f-k">締め切り</span>
            <span>{deadline}</span>
          </li>
        ) : null}
        {survey.questions.some((q) => q.required) ? (
          <li className="f-k">
            <span aria-hidden="true">*</span> は、必須の質問です
          </li>
        ) : null}
      </ul>
      {submitted ? (
        <p className="resume">
          {collaborative
            ? '提出済みです。締め切りまでは、みんなで直して、もう一度出せます。'
            : '提出済みです。締め切りまでは、直して、もう一度出せます。'}
        </p>
      ) : null}
      {resumable && !submitted ? (
        <p className="resume">
          途中まで答えています（{progress.answered} / {progress.total} 問）
        </p>
      ) : null}
      <p className="privacy">
        <LockIcon />
        {invitee !== null ? (
          // 記名（招待）：誰として答えているか・この URL は本人専用・記名で記録される、を、ここで 1 回だけ言う
          <span>
            <strong>{invitee}</strong>
            {INVITEE_NOTICE}
          </span>
        ) : (
          <span>{privacy}</span>
        )}
      </p>
      {collaborative && canEdit ? <NameCard value={name} onChange={setName} /> : null}
      <div className="actions">
        <button
          type="button"
          className="btn primary xl"
          id="btn-start"
          onClick={() => {
            if (collaborative && canEdit) commitName();
            store.getState().start();
          }}
        >
          {resumable ? `続きから（${progress.answered} / ${progress.total} 問）` : 'はじめる'}
        </button>
        {resumable && canRestart ? (
          <button type="button" className="btn ghost" onClick={() => void confirmReset(store)}>
            最初からやり直す
          </button>
        ) : null}
      </div>
      {canEdit ? (
        <p className="alt">
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              if (collaborative && canEdit) commitName(); // 決めた名前で、読み込む（空なら「匿名」）
              pickFile();
            }}
          >
            回答ファイルを読み込む
          </button>
        </p>
      ) : null}
    </div>
  );
}

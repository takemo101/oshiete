// 完了：お礼・（オフラインなら）返し方・回答の書き出し。ホスト型は、提出のお礼と「回答を直す」（締め切りまで）。
// AI が終えたあと・ホスト型の参照のみは、終了のお知らせと、回答を見る（見るだけ）。
import { Md } from '../../markdown/Md';
import { useApp, useAppStore } from '../../store/context';
import { deadlineLabel, isCollaborative, isHost } from '../../store/derive';
import { CheckIcon } from '../chrome/icons';
import { ExportPanel } from '../export/ExportPanel';

export function DoneScreen() {
  const store = useAppStore();
  const survey = useApp((s) => s.survey);
  const link = useApp((s) => s.link);
  const closed = link?.closed === true;
  const host = useApp(isHost);
  const collaborative = useApp(isCollaborative);
  const deadline = useApp(deadlineLabel);
  return (
    <div className="done">
      <div className="done-mark" aria-hidden="true">
        <CheckIcon />
      </div>
      <h1 className="screen-title" tabIndex={-1} data-focus="">
        {closed
          ? host
            ? '回答の受け付けは、終了しました'
            : 'ご協力ありがとうございました'
          : 'ご回答ありがとうございました'}
      </h1>
      {closed ? (
        link.closeMessage ? (
          <Md src={link.closeMessage} className="done-msg" />
        ) : link.host?.expired ? (
          <p className="lead">期限が過ぎました。このアンケートは、回答を受け付けていません。</p>
        ) : (
          <p className="lead">このアンケートは、終了しました。</p>
        )
      ) : (
        <>
          {survey.thanks ? <Md src={survey.thanks} className="done-msg" /> : null}
          {host ? (
            <p className="lead">
              {collaborative ? '回答を提出しました（みんなの回答です）。' : '回答を提出しました。'}
              {deadline ? `${deadline}、` : '公開している間は、'}
              「回答を直す」から、直して、もう一度出せます。
            </p>
          ) : null}
          {link ? null : (
            <>
              <ol className="steps">
                <li>下の「回答ファイル（.md）」で、回答を書き出します。</li>
                <li>
                  {survey.returnTo ? '次の方法で' : 'アンケートを渡してくれた方に'}
                  、書き出したファイルを返してください。
                </li>
              </ol>
              {survey.returnTo ? (
                <div className="return-to">
                  <div className="return-h">返し方</div>
                  <Md src={survey.returnTo} className="return-md" />
                </div>
              ) : null}
            </>
          )}
        </>
      )}
      {closed ? (
        <div className="actions">
          <button type="button" className="btn outline" onClick={() => store.getState().goToReview()}>
            {host && !collaborative ? 'あなたの回答を見る' : '回答を見る'}
          </button>
        </div>
      ) : null}
      <ExportPanel />
      {closed ? null : (
        <div className="actions">
          <button type="button" className="btn ghost" onClick={() => store.getState().reopen()}>
            {host ? '回答を直す' : '回答を見直す'}
          </button>
        </div>
      )}
    </div>
  );
}

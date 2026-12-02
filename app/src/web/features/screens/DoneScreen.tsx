// 完了：お礼・（オフラインなら）返し方・回答の書き出し。AI モードで、AI が終えたあとは、終了のお知らせと、回答を見る（見るだけ）。
import { Md } from '../../markdown/Md';
import { useApp, useAppStore } from '../../store/context';
import { CheckIcon } from '../chrome/icons';
import { ExportPanel } from '../export/ExportPanel';

export function DoneScreen() {
  const store = useAppStore();
  const survey = useApp((s) => s.survey);
  const link = useApp((s) => s.link);
  const closed = link?.closed === true;
  return (
    <div className="done">
      <div className="done-mark" aria-hidden="true">
        <CheckIcon />
      </div>
      <h1 className="screen-title" tabIndex={-1} data-focus="">
        {closed ? 'ご協力ありがとうございました' : 'ご回答ありがとうございました'}
      </h1>
      {closed ? (
        link.closeMessage ? (
          <Md src={link.closeMessage} className="done-msg" />
        ) : (
          <p className="lead">このアンケートは、終了しました。</p>
        )
      ) : (
        <>
          {survey.thanks ? <Md src={survey.thanks} className="done-msg" /> : null}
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
            回答を見る
          </button>
        </div>
      ) : null}
      <ExportPanel />
      {closed ? null : (
        <div className="actions">
          <button type="button" className="btn ghost" onClick={() => store.getState().reopen()}>
            回答を見直す
          </button>
        </div>
      )}
    </div>
  );
}

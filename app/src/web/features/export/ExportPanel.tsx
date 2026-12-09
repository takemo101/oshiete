// 回答の書き出し（回答ファイル .md・.json・.csv・コピー）。完了画面と、メニューの「途中保存して書き出す」で、同じ部品を使う。ホスト型でも、自分の回答だけ。
import { useMemo, useRef, useState } from 'react';
import { buildAnswersDoc, toAnswersFile, toCSV } from '../../../shared';
import { useApp, useAppStore } from '../../store/context';
import { editable, isHost } from '../../store/derive';
import { answersFileName, copyText, downloadText } from './files';

export function ExportPanel() {
  const store = useAppStore();
  const survey = useApp((s) => s.survey);
  const sheet = useApp((s) => s.sheet);
  const hash = useApp((s) => s.hash);
  const host = useApp(isHost);
  const canEdit = useApp(editable);
  const [message, setMessage] = useState('');
  const fallback = useRef<HTMLTextAreaElement>(null);

  const doc = useMemo(() => buildAnswersDoc(survey, sheet, { hash }), [survey, sheet, hash]);
  const rest = doc.progress.unanswered + doc.progress.partial;

  const download = (ext: 'md' | 'json' | 'csv') => {
    const name = answersFileName(survey.id, sheet.respondent, ext, new Date());
    if (ext === 'md') downloadText(name, toAnswersFile(survey, doc), 'text/markdown;charset=utf-8');
    else if (ext === 'json') downloadText(name, JSON.stringify(doc, null, 2), 'application/json;charset=utf-8');
    else downloadText(name, toCSV(doc, survey), 'text/csv;charset=utf-8');
    store.getState().markExported();
    setMessage(`ダウンロードしました。ブラウザのダウンロード先を確認してください（${name}）`);
  };
  const copy = async () => {
    const copied = await copyText(toAnswersFile(survey, doc), fallback.current);
    if (copied) {
      store.getState().markExported();
      if (fallback.current) fallback.current.hidden = true;
      setMessage('回答をコピーしました。メールやチャットに、貼り付けてください');
    } else {
      setMessage('コピーできませんでした。下の文字を、すべて選択してコピーしてください（⌘C / Ctrl+C）');
    }
  };

  return (
    <section className="export" aria-label="回答の書き出し">
      <h2 className="ex-title">回答を書き出す</h2>
      {survey.askRespondent && !host ? ( // ホスト型は、匿名（名前を聞かない）
        <label className="field">
          <span className="field-l">お名前（任意）</span>
          <input
            type="text"
            className="txt"
            autoComplete="name"
            placeholder="回答ファイルの名前に入ります"
            maxLength={60}
            value={sheet.respondent}
            onChange={(e) => store.getState().setRespondent(e.target.value)}
          />
        </label>
      ) : null}
      <p className={`ex-status${rest > 0 ? ' warn' : ''}`}>
        {rest === 0 ? '全問回答済みです。' : `一部は未回答のまま書き出されます（${rest} 問）。`}
      </p>
      <div className="ex-btns">
        <button type="button" className="btn primary lg" onClick={() => download('md')}>
          回答ファイル（.md）
        </button>
        <button type="button" className="btn outline" onClick={() => download('json')}>
          JSON（.json）
        </button>
        <button type="button" className="btn outline" onClick={() => download('csv')}>
          表計算用（.csv）
        </button>
        <button type="button" className="btn outline" onClick={() => void copy()}>
          回答をコピー
        </button>
      </div>
      <p className="hint">
        回答ファイル（.md）は、読める文章と、読み戻し用のデータを 1 つにしたものです。
        {canEdit ? 'あとで「ファイルから読み込む」と、続きから答えられます。' : ''}
      </p>
      <p className="ex-msg" role="status" aria-live="polite">
        {message}
      </p>
      <textarea ref={fallback} className="txt ex-fallback" rows={6} readOnly hidden aria-label="回答（コピー用）" />
    </section>
  );
}

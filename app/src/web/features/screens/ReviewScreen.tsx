// 回答の確認：質問ごとに、回答・状態・補足を一覧にして、「この回答を直す」で戻れる。必須が未回答なら、先に知らせる。
// AI が終えたあと・ホスト型の参照のみ（`editable` でない）は、見るだけ：直すボタンも、必須の案内も出さない。
import { useMemo } from 'react';
import { type AnswerEntry, buildAnswersDoc, invalidOf, isAnswerable, problemOf, type Question } from '../../../shared';
import { Md } from '../../markdown/Md';
import { plainText } from '../../markdown/render';
import { useApp, useAppStore } from '../../store/context';
import { editable, isAi, isCollaborative, isHost } from '../../store/derive';
import { STATUS_LABEL, StatusIcon } from '../chrome/icons';
import { cardIdOf } from '../question/anchors';

function textOf(entry: AnswerEntry | undefined): string {
  if (!entry) return '';
  if (entry.status === 'answered' || entry.status === 'partial') return entry.text ?? '';
  if (entry.status === 'unknown') return 'わからない';
  if (entry.status === 'declined') return '答えたくない';
  return '';
}

/** 案ごとの意見・ピン（compare）の件数。どちらもなければ、空 */
function extrasText(entry: AnswerEntry | undefined): string {
  const notes = Object.keys(entry?.notes ?? {}).length;
  const pins = entry?.pins?.length ?? 0;
  return [notes > 0 ? `意見 ${notes} 件` : '', pins > 0 ? `ピン ${pins} 件` : ''].filter(Boolean).join('・');
}

function ReviewRow({
  question,
  entry,
  number,
  needs,
  canEdit,
}: {
  readonly question: Question;
  readonly entry: AnswerEntry | undefined;
  readonly number: number;
  readonly needs: boolean;
  readonly canEdit: boolean;
}) {
  const store = useAppStore();
  const status = entry?.status ?? 'unanswered';
  const text = textOf(entry);
  const extras = extrasText(entry);
  return (
    <li className={`rv-item st-${status}${needs ? ' needs' : ''}`} id={cardIdOf(question.id)} tabIndex={-1}>
      <div className="rv-body">
        <span className="rv-no">Q{number}</span>
        <div className="rv-qt">
          <Md inline src={question.title} className="rv-q" />
          {question.required ? (
            <span className="req-mark">
              <span aria-hidden="true">*</span>
              <span className="sr-only">必須</span>
            </span>
          ) : null}
        </div>
        {text ? <div className="rv-a">{text}</div> : <div className="rv-a none">—</div>}
        {entry?.invalid ? <div className="rv-c rv-invalid">{entry.invalid}</div> : null}
        {extras ? <div className="rv-c">{extras}</div> : null}
        {entry?.comment ? <div className="rv-c">補足：{entry.comment}</div> : null}
      </div>
      <div className="rv-side">
        <span className={`tag st st-${status}`}>
          <StatusIcon status={status} />
          {entry?.invalid ? '入力の誤り' : STATUS_LABEL[status]}
        </span>
        {canEdit ? (
          <button
            type="button"
            className="btn ghost sm"
            aria-label="この回答を直す"
            onClick={() => store.getState().editQuestion(question.id)}
          >
            直す
          </button>
        ) : null}
      </div>
    </li>
  );
}

export function ReviewScreen() {
  const store = useAppStore();
  const survey = useApp((s) => s.survey);
  const sheet = useApp((s) => s.sheet);
  const hash = useApp((s) => s.hash);
  const visible = useApp((s) => s.visible);
  const numbers = useApp((s) => s.numbers);
  const missing = useApp((s) => s.missing);
  const invalid = useApp((s) => s.invalid);
  const link = useApp((s) => s.link);
  const unsent = useApp((s) => s.unsent.length);
  const canEdit = useApp(editable);
  const ai = useApp(isAi);
  const host = useApp(isHost);
  const collaborative = useApp(isCollaborative);
  const waiting = link?.waiting === true;
  const finishLabel = ai ? '「AI に送る」' : '「完了」';

  const entries = useMemo(
    () => new Map(buildAnswersDoc(survey, sheet, { hash }).answers.map((e) => [e.id, e])),
    [survey, sheet, hash],
  );
  // 見るだけのとき（AI が終えたあと）は、直す・足す案内を出さない
  const needing = new Set(canEdit ? [...missing, ...invalid].map((q) => q.id) : []);

  return (
    <div className="review">
      <h1 className="screen-title" tabIndex={-1} data-focus="">
        回答の確認
      </h1>
      <p className="lead">
        {!canEdit
          ? host
            ? `このアンケートは、参照のみです。${collaborative ? 'みんなの回答' : 'あなたの回答'}は、見るだけです（書き出しは、右上のメニューからできます）。`
            : 'このアンケートは終了しました。回答は、見るだけです（書き出しは、右上のメニューからできます）。'
          : waiting
            ? 'AI に送った回答です。直したいところがあれば、直せます（直した回答は、次に送るときに含まれます）。'
            : `内容を確かめてから、${finishLabel}を押してください。${ai ? '途中までの回答も、AI に送れます。' : ''}`}
      </p>
      {canEdit && ai && !waiting && unsent === 0 ? (
        <p className="hint">送っていない回答は、ありません（回答を足したり直したりすると、また送れます）。</p>
      ) : null}
      {canEdit && missing.length > 0 ? (
        <div className="missing" role="alert">
          <div className="missing-h">
            必須の質問に、まだ答えていないものが {missing.length} 問あります
            {ai ? '（このまま、途中までの回答を AI に送ることもできます）' : `（答えると${finishLabel}を押せます）`}
          </div>
          <ul>
            {missing.map((q) => (
              <li key={q.id}>
                <button type="button" className="link-btn" onClick={() => store.getState().editQuestion(q.id)}>
                  Q{numbers[q.id]}　{plainText(q.title)}
                </button>
                <span className="why"> — {problemOf(q, sheet.answers[q.id])}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {canEdit && invalid.length > 0 ? (
        <div className="missing" role="alert">
          <div className="missing-h">
            入力の形が正しくないものが {invalid.length} 問あります
            {ai ? '（このまま、途中の回答として AI に送ることもできます）' : `（直すと${finishLabel}を押せます）`}
          </div>
          <ul>
            {invalid.map((q) => (
              <li key={q.id}>
                <button type="button" className="link-btn" onClick={() => store.getState().editQuestion(q.id)}>
                  Q{numbers[q.id]}　{plainText(q.title)}
                </button>
                <span className="why"> — {invalidOf(q, sheet.answers[q.id])}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {link?.submitError ? (
        <div className="banner warn" role="alert">
          {link.submitError}
        </div>
      ) : null}
      {survey.sections.map((section) => {
        const rows = section.questions.filter((q) => isAnswerable(q) && visible[q.id]);
        if (rows.length === 0) return null;
        return (
          <section className="rv-sec" key={section.id}>
            {section.title ? <h2 className="rv-sec-title">{section.title}</h2> : null}
            <ul className="rv-list">
              {rows.map((q) => (
                <ReviewRow
                  key={q.id}
                  question={q}
                  entry={entries.get(q.id)}
                  number={numbers[q.id] ?? 0}
                  needs={needing.has(q.id)}
                  canEdit={canEdit}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

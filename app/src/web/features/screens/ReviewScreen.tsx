// 回答の確認：質問ごとに、回答・状態・補足を一覧にして、「この回答を直す」で戻れる。必須が未回答なら、先に知らせる。
// AI が終えたあと・ホスト型の参照のみ（`editable` でない）は、見るだけ：直すボタンも、必須の案内も出さない。
import { useMemo, useState } from 'react';
import {
  buildAnswersDoc,
  type EntryView,
  entryViewsOf,
  invalidOf,
  invariant,
  isAnswerable,
  problemOf,
} from '../../../shared';
import { plainText } from '../../markdown/render';
import { useApp, useAppStore } from '../../store/context';
import { editable, isAi, isCollaborative, isHost } from '../../store/derive';
import { ReviewRow } from '../review/ReviewRow';
import { ReviewSummary } from '../review/ReviewSummary';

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

  const [onlyOpen, setOnlyOpen] = useState(false);
  const views = useMemo(
    () =>
      new Map<string, EntryView>(entryViewsOf(survey, buildAnswersDoc(survey, sheet, { hash })).map((v) => [v.id, v])),
    [survey, sheet, hash],
  );
  const progress = useApp((s) => s.progress);
  const rows = survey.questions.filter((q) => isAnswerable(q) && visible[q.id]);
  // `buildAnswersDoc` は、答えるすべての質問の回答を持つ（なければ、契約違反）
  const viewOf = (id: string): EntryView => {
    const found = views.get(id);
    invariant(found !== undefined, `質問 ${id} の回答がありません`);
    return found;
  };
  const isOpen = (id: string) => {
    const status = viewOf(id).status;
    return status === 'unanswered' || status === 'partial';
  };
  const counts = {
    answered: progress.answered,
    total: progress.total,
    unanswered: rows.filter((q) => viewOf(q.id).status === 'unanswered').length,
    requiredMissing: canEdit ? missing.length : 0,
    hidden: rows.filter((q) => !isOpen(q.id)).length,
  };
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
      <ReviewSummary counts={counts} onlyOpen={onlyOpen} onToggle={() => setOnlyOpen(!onlyOpen)} />
      {onlyOpen && counts.hidden === rows.length ? (
        <p className="hint" role="status">
          未回答・途中の質問は、ありません。
        </p>
      ) : null}
      {survey.sections.map((section) => {
        const rows = section.questions.filter((q) => isAnswerable(q) && visible[q.id] && (!onlyOpen || isOpen(q.id)));
        if (rows.length === 0) return null;
        return (
          <section className="rv-sec" key={section.id}>
            {section.title ? <h2 className="rv-sec-title">{section.title}</h2> : null}
            <ul className="rv-list">
              {rows.map((q) => (
                <ReviewRow
                  key={q.id}
                  question={q}
                  view={viewOf(q.id)}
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

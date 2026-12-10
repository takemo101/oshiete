// 確認画面の 1 行：番号・題・必須の印・状態のタグ・「直す」を頭に置き、回答は、その下に、題と左端をそろえて見せる。
// 回答の見せ方は shared の `EntryView`（種類ごとの `view`）が決め、ここは、描くだけ。
import { type EntryView, type Question, STATUS_LABEL } from '../../../shared';
import { Md } from '../../markdown/Md';
import { useAppStore } from '../../store/context';
import { StatusIcon } from '../chrome/icons';
import { cardIdOf } from '../question/anchors';
import { AnswerBody } from './AnswerBody';
import { QuoteBlock } from './quote';

export function ReviewRow({
  question,
  view,
  number,
  needs,
  canEdit,
}: {
  readonly question: Question;
  readonly view: EntryView;
  readonly number: number;
  readonly needs: boolean;
  readonly canEdit: boolean;
}) {
  const store = useAppStore();
  const pass = view.status === 'unknown' || view.status === 'declined';
  return (
    <li className={`rv-item st-${view.status}${needs ? ' needs' : ''}`} id={cardIdOf(question.id)} tabIndex={-1}>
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
      <div className="rv-side">
        <span className={`tag st st-${view.status}`}>
          <StatusIcon status={view.status} />
          {view.statusLabel}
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
      <div className="rv-detail">
        <div className="rv-a" data-empty={view.body === null && !pass ? '' : undefined}>
          {pass ? (
            <span className="av-chip av-pass">
              <StatusIcon status={view.status} />
              {STATUS_LABEL[view.status]}
            </span>
          ) : null}
          {view.body ? (
            <AnswerBody view={view.body} />
          ) : pass ? null : (
            <span className="av-none">{STATUS_LABEL.unanswered}</span>
          )}
        </div>
        {view.problem ? (
          <p className={`rv-problem${view.tone === 'danger' ? ' rv-invalid' : ''}`}>
            {view.tone === 'danger' ? view.problem : `途中です：${view.problem}`}
          </p>
        ) : null}
        {view.comment ? <QuoteBlock text={view.comment} label="補足" /> : null}
      </div>
    </li>
  );
}

// 「質問の一覧」の 1 行：回答の状態の印（色だけに頼らない：記号＋読み上げ用の文字）・Q の番号・題・必須。
// 「途中」の質問は、理由（`problemOf`）を、行の `title` と、読み上げ用の文字にも出す。
import type { AnswerStatus, Question } from '../../../shared';
import { plainText } from '../../markdown/render';
import { STATUS_LABEL, StatusIcon } from '../chrome/icons';

/** 読み上げ用の文字：「途中。合計を 100 点にしてください、」「新着、未回答、」 */
export function spokenStatus(status: AnswerStatus, problem: string | null, fresh = false): string {
  const label = STATUS_LABEL[status];
  const state = status === 'partial' && problem ? `${label}。${problem}` : label;
  return `${fresh ? '新着、' : ''}${state}、`;
}

interface OutlineItemProps {
  readonly question: Question;
  readonly number: number;
  readonly status: AnswerStatus;
  /** まだ満たされていない理由（途中のとき。なければ null） */
  readonly problem: string | null;
  readonly current: boolean;
  readonly fresh?: boolean;
  readonly onJump: (id: Question['id']) => void;
}

export function OutlineItem({ question, number, status, problem, current, fresh = false, onJump }: OutlineItemProps) {
  const title = plainText(question.title);
  return (
    <li>
      <button
        type="button"
        className={`ol-item st-${status}`}
        aria-current={current ? 'true' : undefined}
        data-qid={question.id}
        title={status === 'partial' && problem ? `${title}（${problem}）` : title}
        onClick={() => onJump(question.id)}
      >
        <span className="ol-mark" aria-hidden="true">
          <StatusIcon status={status} />
        </span>
        <span className="sr-only">{spokenStatus(status, problem, fresh)}</span>
        <span className="ol-no">
          <span className="sr-only">Q</span>
          {number}
        </span>
        <span className="ol-t">{title}</span>
        {question.required ? (
          <span className="ol-req">
            <span aria-hidden="true">*</span>
            <span className="sr-only">必須</span>
          </span>
        ) : null}
        {fresh ? (
          <span className="ol-new" aria-hidden="true">
            新着
          </span>
        ) : null}
      </button>
    </li>
  );
}

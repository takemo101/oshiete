// 説明（答えない）。見た目だけの、お知らせ。
import type { InfoQuestion } from '../../../shared';
import { Md } from '../../markdown/Md';
import { AlertIcon, InfoIcon, TipIcon } from '../chrome/icons';
import { cardIdOf } from './anchors';
import type { QuestionViewProps } from './types';

const MARK = { warn: <AlertIcon />, tip: <TipIcon />, info: <InfoIcon /> } as const;

export function InfoView({ question }: QuestionViewProps<InfoQuestion>) {
  return (
    <aside className={`info tone-${question.tone}`} id={cardIdOf(question.id)} data-qid={question.id}>
      <span className="info-mark" aria-hidden="true">
        {MARK[question.tone]}
      </span>
      <div className="info-body">
        {question.title ? <Md inline as="div" src={question.title} className="info-title" /> : null}
        {question.description ? <Md src={question.description} className="info-desc" /> : null}
      </div>
    </aside>
  );
}

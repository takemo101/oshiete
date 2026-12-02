// はい／いいえ。単一選択の、2 択の大きなボタン。
import type { YesNoQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import { stringOf } from './answer-values';
import { RadioChoices } from './single';
import type { QuestionViewProps } from './types';

export function YesNoView({ question, answer, actions }: QuestionViewProps<YesNoQuestion>) {
  return (
    <RadioChoices
      titleId={titleIdOf(question.id)}
      questionId={question.id}
      options={question.options}
      chosen={stringOf(answer?.value)}
      other=""
      actions={actions}
      layout="cards"
      yesNo
    />
  );
}

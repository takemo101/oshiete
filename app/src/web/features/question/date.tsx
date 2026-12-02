// 日付（ブラウザの日付入力）。
import type { DateQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import type { QuestionViewProps } from './types';

export function DateView({ question, answer, actions }: QuestionViewProps<DateQuestion>) {
  return (
    <div className="date-wrap">
      <input
        type="date"
        className="txt date"
        aria-labelledby={titleIdOf(question.id)}
        value={typeof answer?.value === 'string' ? answer.value : ''}
        onChange={(e) => actions.setValue(e.target.value || undefined)}
      />
    </div>
  );
}

// AI モード：「未送信」の質問（最後に AI に送った回答から、変わった質問）。
import { type Answer, type AnswerSheet, isAnswerable, type Question, type Survey } from '../../shared';

type Visible = Readonly<Record<string, boolean>>;

/** 回答の同一判定用の文字（キーの並びが違っても、同じ回答は、同じ文字になる） */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const sameAnswer = (a: Answer | undefined, b: Answer | undefined): boolean => canonical(a ?? {}) === canonical(b ?? {});

/** 最後に送った回答から変わった、表示中の質問 */
export function unsentQuestions(
  survey: Survey,
  visible: Visible,
  sheet: AnswerSheet,
  sent: Readonly<Record<string, Answer>>,
): readonly Question[] {
  return survey.questions.filter(
    (q) => isAnswerable(q) && visible[q.id] && !sameAnswer(sheet.answers[q.id], sent[q.id]),
  );
}

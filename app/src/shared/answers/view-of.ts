// 回答 1 件（`AnswerEntry`）の見せ方。種類ごとの実装は `QuestionKind.view`。見せる中身がなければ null（未回答・わからない・答えたくない・条件で非表示）。
import { kindOf } from '../survey/kinds';
import type { Question } from '../survey/types';
import type { AnswerEntry } from './types';
import type { AnswerView } from './view';

export const answerViewOf = (q: Question, e: AnswerEntry): AnswerView | null => kindOf(q).view(q, e);

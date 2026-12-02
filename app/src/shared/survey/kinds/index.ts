// 質問の種類の登録簿。種類を足して実装を忘れると、ここで型エラーになる（docs/design-principles.md の 3）。
import type { AnswerableQuestion, Question, QuestionOf, QuestionType } from '../types';
import { allocateKind } from './allocate';
import { compareKind } from './compare';
import { dateKind } from './date';
import { infoKind } from './info';
import type { QuestionKind } from './kind';
import { listKind } from './list';
import { matrixKind } from './matrix';
import { multiKind } from './multi';
import { numberKind } from './number';
import { rankKind } from './rank';
import { scaleKind } from './scale';
import { singleKind } from './single';
import { textKind } from './text';
import { yesNoKind } from './yesno';

export const kinds: { readonly [K in QuestionType]: QuestionKind<QuestionOf<K>> } = {
  single: singleKind,
  multi: multiKind,
  yesno: yesNoKind,
  scale: scaleKind,
  text: textKind,
  number: numberKind,
  date: dateKind,
  rank: rankKind,
  matrix: matrixKind,
  allocate: allocateKind,
  list: listKind,
  compare: compareKind,
  info: infoKind,
};

/**
 * 質問に対応する、種類の実装。
 * 各メソッドは、自分の種類の質問だけを受ける（`kinds` の型が、`q.type` との対応を保証する）。
 * メソッドの引数は、双変なので、`QuestionKind<Question>` として扱える（型の `as` は要らない）。
 */
export const kindOf = (q: Question): QuestionKind<Question> => kinds[q.type];

/** 答える質問か（info 以外）。登録簿の `answerable` が正本 */
export const isAnswerable = (q: Question): q is AnswerableQuestion => kindOf(q).answerable;

export { COMPARE_MAX_OPTIONS, fitOpinions, PINS_MAX } from './compare';
export type { EntryExtras, QuestionKind } from './kind';

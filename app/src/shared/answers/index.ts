// 回答の公開口。外からは、ここだけを import する。

export {
  type Aggregate,
  aggregate,
  type LabeledDoc,
  type NoteItem,
  type PinItem,
  type QuestionTally,
  type Tallied,
  type TextItem,
  tallyQuestions,
} from './aggregate';
export { encodeCsv, toCSV } from './csv';
export { ANSWERS_FORMAT, buildAnswersDoc } from './doc';
export { parseAnswersDoc, parseAnswersFile } from './file';
export { type EntryFit, type Fit, fitOf } from './fit';
export { type Followup, followupDefinition } from './followup';
export { adoptAnswers, importAnswers, importEntries } from './import';
export { toAnswersFile, toMarkdown } from './markdown';
export { emptySheet, hasAnyAnswer, withAnswer, withFinished, withPass, withRespondent } from './sheet';
export type { Progress } from './status';
export {
  answerText,
  blockingProblemOf,
  invalidOf,
  isSatisfied,
  missingRequired,
  problemOf,
  progressOf,
  statusOf,
} from './status';
export type * from './types';

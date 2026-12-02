// アンケート（定義）の公開口。外からは、ここだけを import する。

export { computeVisible, conditionRefs } from './condition';
export { hashSurvey, isAiOnlyKey, stripForCustomer, usesMermaid } from './customer';
export { estimateMinutes } from './estimate';
export { formatIssue } from './issues';
export {
  COMPARE_MAX_OPTIONS,
  type EntryExtras,
  fitOpinions,
  isAnswerable,
  kindOf,
  kinds,
  PINS_MAX,
  type QuestionKind,
} from './kinds';
export { pagesOf, questionNumbers } from './pages';
export { inspectSurvey, parseSurvey, type SurveyInspection } from './parse';
export { BLOCK_LABEL, BLOCK_TYPES, pinWhere } from './preview';
export { questionIndex } from './questions';
export type * from './types';
export { QUESTION_TYPES } from './types';

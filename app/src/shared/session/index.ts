// AI モードの往復の規則（Session・Round・digest・入出力スキーマ・ポート）の公開口。外からは、ここだけを import する。
export {
  addOptionsTo,
  appendSections,
  asSurveyJson,
  type Definition,
  type OptionAddition,
  type SurveyJson,
} from './definition';
export { buildDigest, buildMoreDigest, type Change, findProblems, type Problem } from './digest';
export type { InputIssue, SessionError } from './errors';
export { MORE_COUNT_MAX, MORE_PROMPT_MAX } from './limits';
export { InMemorySessionLock, InMemorySessionRepository, KeyedMutex } from './memory';
export { describeError } from './messages';
export type {
  Clock,
  Notifier,
  ScreenEvent,
  SessionDeps,
  SessionId,
  SessionLock,
  SessionRepository,
} from './ports';
export {
  ApplyInput,
  CloseBody,
  type ClosedEvent,
  NotifyBody,
  type PublicMeta,
  parseApplyInput,
  parseCloseBody,
  parseMoreBody,
  parseStateBody,
  publicMeta,
  StateBody,
  type StateResponse,
  StateResponseSchema,
  type SurveyEvent,
  SurveyEventSchema,
  setZodMessages,
  surveyPayload,
} from './protocol';
export { type MoreRequest, type MoreRound, type Round, Rounds, type SubmitRound } from './rounds';
export { type AiMessage, type ApplyOutcome, type Closed, type Reply, Session, type SessionParts } from './session';
export {
  type Applied,
  applyReply,
  autosave,
  checkInbox,
  closeByCustomer,
  type Feedback,
  type FeedbackProgress,
  type Inbox,
  type MoreFeedback,
  type Opened,
  openSession,
  requestMore,
  type SessionSummary,
  type SubmitFeedback,
  submitAnswers,
  summaryOf,
} from './usecases';

// 回答シートと定義から決まる値と、状態から読み取る小さな判定（購読は `useApp(canFinish)` のように、選択関数で行う）。
import {
  type Answer,
  type AnswerSheet,
  type AnswerValue,
  computeVisible,
  invalidOf,
  isAnswerable,
  missingRequired,
  pagesOf,
  progressOf,
  type Question,
  type QuestionId,
  questionIndex,
  questionNumbers,
  type Survey,
} from '../../shared';
import type { AiMessage, SheetBody } from '../features/session/api';
import { formatTime } from '../features/session/format-time';
import type { RoomParticipant } from '../features/session/room-api';
import { outlineGroups } from './navigation';
import { ANONYMOUS } from './room-name';
import type { AppState, Derived, RoomLink } from './state';
import { unsentQuestions } from './unsent';

export function derive(survey: Survey, sheet: AnswerSheet, sent: Readonly<Record<string, Answer>>): Derived {
  const visible = computeVisible(survey, sheet);
  const missingIds = new Set(missingRequired(survey, visible, sheet.answers));
  const missing = survey.questions.filter((q) => missingIds.has(q.id));
  const invalid = survey.questions.filter(
    (q) => isAnswerable(q) && visible[q.id] && invalidOf(q, sheet.answers[q.id]) !== null,
  );
  return {
    visible,
    pages: pagesOf(survey, visible),
    numbers: questionNumbers(survey, visible),
    questions: questionIndex(survey),
    progress: progressOf(survey, sheet),
    missing,
    invalid,
    outline: outlineGroups(survey, visible),
    unsent: unsentQuestions(survey, visible, sheet, sent),
  };
}

/** 選択肢の「その他」が選ばれていなければ、自由記述（other）は残さない */
export function otherStillChosen(q: Question, value: AnswerValue | undefined): boolean {
  if (!('options' in q) || value === undefined) return false;
  const chosen: readonly unknown[] = Array.isArray(value) ? value : [value];
  return q.options.some((o) => o.other === true && chosen.includes(o.id));
}

/** 「完了」できる：必須が満たされていて、入力の形も正しい */
export const canFinish = (s: Pick<AppState, 'missing' | 'invalid'>): boolean =>
  s.missing.length === 0 && s.invalid.length === 0;

/** ホスト型（オンラインで、おおぜいが答える）。AI の往復（AI に送る・ベル・待機・追加の質問）は、使わない */
export const isHost = (s: Pick<AppState, 'link'>): boolean => s.link?.host != null;

/** AI モード（ローカルのサーバーと、AI の往復をする） */
export const isAi = (s: Pick<AppState, 'link'>): boolean => s.link !== null && s.link.host === null;

/** 「AI に送る」を押せる：AI モードで、直せる状態（AI が終えたあとでない）で、送っている最中でなく、送る内容（未送信の質問）がある（必須が残っていても送れる） */
export const canSendToAi = (s: Pick<AppState, 'link' | 'unsent'>): boolean =>
  isAi(s) && editable(s) && s.link !== null && !s.link.submitting && s.unsent.length > 0;

/** ホスト型の「完了」（提出）を押せる：直せる状態で、送っている最中でなく、必須が満たされていて、入力の形も正しい */
export const canSubmit = (s: Pick<AppState, 'link' | 'missing' | 'invalid'>): boolean =>
  isHost(s) && s.link !== null && !s.link.closed && !s.link.submitting && canFinish(s);

/** 招待された人の名前（記名のとき）。匿名・ホスト型でないときは null */
export function inviteeName(s: Pick<AppState, 'link'>): string | null {
  const respondent = s.link?.host?.respondent;
  return respondent?.kind === 'invite' ? respondent.name : null;
}

/** 締め切りを過ぎた（読めない日時は、過ぎていない） */
export function deadlinePassed(deadline: string | null, at: Date): boolean {
  if (deadline === null) return false;
  const ms = Date.parse(deadline);
  return !Number.isNaN(ms) && ms <= at.getTime();
}

/** 締め切りの日時：「12/20 17:00」（この端末の時刻）。なければ（読めなければ）null */
export function deadlineAt(s: Pick<AppState, 'link'>): string | null {
  const deadline = s.link?.host?.deadline;
  const at = deadline ? formatTime(deadline) : '';
  return at === '' ? null : at;
}

/** 締め切りの表示：「12/20 17:00 まで」 */
export function deadlineLabel(s: Pick<AppState, 'link'>): string | null {
  const at = deadlineAt(s);
  return at === null ? null : `${at} まで`;
}

/** 回答を、直せる（AI が終えたあとは、見るだけ。「直せるか」の規則は、ここだけに置く） */
export const editable = (s: Pick<AppState, 'link'>): boolean => s.link?.closed !== true;

/** 補足欄を、開いているか（開閉の操作がなければ、補足があるかで決める） */
export const isCommentOpen = (s: Pick<AppState, 'commentOpen' | 'sheet'>, qid: QuestionId): boolean =>
  s.commentOpen[qid] ?? Boolean(s.sheet.answers[qid]?.comment);

/** 読んでいないメッセージの id（messages は新しい順。`readId` より新しいもの。`readId` が無ければ、すべて） */
export function unreadMessageIds(messages: readonly AiMessage[], readId: string | null): readonly string[] {
  const at = readId === null ? -1 : messages.findIndex((m) => m.id === readId);
  return (at < 0 ? messages : messages.slice(0, at)).map((m) => m.id);
}

export const bodyOf = (sheet: AnswerSheet): SheetBody => ({
  answers: sheet.answers,
  respondent: sheet.respondent,
  startedAt: sheet.startedAt,
  finished: sheet.finished,
});

/** 共同回答（ホスト型で、1 つの回答を、全員で編集する） */
export const isCollaborative = (s: Pick<AppState, 'room'>): boolean => s.room !== null;

/** 「最初からやり直す」の入口（メニュー・導入）を出す：直せるとき。共同回答は、1 つの回答を、みんなで持つので、出さない。読み込みの入口は、`editable`（共同回答も） */
export const canReset = (s: Pick<AppState, 'link' | 'room'>): boolean => editable(s) && !isCollaborative(s);

/** 参加者の一覧（自分を含める：サーバーが、まだ、自分を数えていないときも）。`me`＝自分 */
export function participantsOf(
  room: Pick<RoomLink, 'participants' | 'you' | 'name'>,
): readonly (RoomParticipant & { readonly me: boolean })[] {
  const list = room.participants.map((p) => ({ ...p, me: room.you !== null && p.pid === room.you }));
  if (list.some((p) => p.me)) return list;
  const me = { pid: room.you ?? '', name: room.name ?? ANONYMOUS, focus: null, lastSeen: '', me: true };
  return [me, ...list];
}

/** 「いま n 人」の n（自分を含む） */
export const participantCount = (s: Pick<AppState, 'room'>): number => (s.room ? participantsOf(s.room).length : 0);

const EDITORS_SHOWN = 2;

/** その質問を、ほかの人が触っている：「田中さんが編集中」。いなければ null（文字列なので、購読しても、再描画が増えない） */
export function editorsLabel(s: Pick<AppState, 'room'>, qid: QuestionId): string | null {
  const room = s.room;
  if (!room) return null;
  const names = room.participants.filter((p) => p.focus === qid && (room.you === null || p.pid !== room.you));
  if (names.length === 0) return null;
  const shown = names.slice(0, EDITORS_SHOWN).map((p) => `${p.name}さん`);
  const more = names.length - shown.length;
  return `${shown.join('、')}${more > 0 ? ` ほか ${more} 人` : ''}が編集中`;
}

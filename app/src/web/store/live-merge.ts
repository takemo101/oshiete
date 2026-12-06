// サーバーから届いたものの取り込み：状態（GET state）の突き合わせと、新しい定義（SSE survey）の分類。純粋な関数。
import { type Answer, type AnswerSheet, hasAnyAnswer, isAnswerable, type QuestionId, type Survey } from '../../shared';
import type { ServerSnapshot } from '../features/session/api';
import { firstNewQuestion, type Visible } from './navigation';

export interface MergedSnapshot {
  readonly sheet: AnswerSheet;
  readonly sent: Readonly<Record<string, Answer>>;
  /** サーバーが空で、この画面の回答を残した（サーバーへ送り直す必要がある） */
  readonly keptLocal: boolean;
}

/**
 * サーバーの回答と画面の回答の、どちらを採るか：サーバーに回答があれば、サーバー。空で、画面にも回答がなければ、サーバー（開始時刻などを取り込む）。
 * サーバーが空で、画面に回答があれば、画面を残す（`keptLocal`）。
 * `sentKnown`：何を送ったかの記録（この端末）がある。なければ、すでに送ったことがあるときだけ、サーバーの回答を「送った」とみなす。
 */
export function mergeSnapshot(
  local: { readonly sheet: AnswerSheet; readonly sent: Readonly<Record<string, Answer>> },
  snapshot: ServerSnapshot,
  sentKnown: boolean,
): MergedSnapshot {
  const server = snapshot.sheet;
  const serverHas = Object.keys(server.answers).length > 0;
  const takeServer = serverHas || !hasAnyAnswer(local.sheet);
  const sheet: AnswerSheet = takeServer
    ? {
        ...server,
        respondent: server.respondent || local.sheet.respondent,
        startedAt: server.startedAt ?? local.sheet.startedAt,
        updatedAt: server.updatedAt ?? local.sheet.updatedAt,
      }
    : local.sheet;
  const { meta } = snapshot;
  // 提出した（ホスト型）・送った（AI）・終えた回答は、「完了」のまま。それ以外は、途中
  const finished = meta.waiting || meta.closed || meta.host !== null ? sheet.finished : false;
  const sent = !sentKnown && takeServer && (meta.round > 1 || meta.waiting) ? sheet.answers : local.sent;
  return { sheet: { ...sheet, finished }, sent, keptLocal: !takeServer };
}

/** 新しい定義で、足された、答えられる質問 */
export function addedQuestions(before: Survey, after: Survey): readonly QuestionId[] {
  const known = new Set(before.questions.map((q) => q.id));
  return after.questions.filter((q) => isAnswerable(q) && !known.has(q.id)).map((q) => q.id);
}

/** 新しい定義が届いたとき、画面で何をするか */
export type Arrival =
  /** 返事を待っていた：新しい質問のページへ移る */
  | { readonly kind: 'jump'; readonly target: QuestionId; readonly arrived: number }
  /** 返事を待っていたが、新しい質問はない（まだ待っていなければ、確認画面へ） */
  | { readonly kind: 'settled' }
  /** 回答の途中：勝手にページを移さず、知らせる */
  | { readonly kind: 'notify-questions'; readonly arrived: number }
  | { readonly kind: 'notify-message' }
  | { readonly kind: 'quiet' };

export function arrivalOf(input: {
  readonly waitingScreen: boolean;
  readonly before: Survey;
  readonly after: Survey;
  readonly added: readonly QuestionId[];
  /** 取り込んだあとの、表示中の質問 */
  readonly visible: Visible;
  readonly latestMessageBefore: string | undefined;
  readonly latestMessageAfter: string | undefined;
}): Arrival {
  const arrived = input.added.filter((id) => input.visible[id]).length;
  if (input.waitingScreen) {
    const target = firstNewQuestion(input.before, input.after, input.visible);
    return target ? { kind: 'jump', target, arrived } : { kind: 'settled' };
  }
  if (arrived > 0) return { kind: 'notify-questions', arrived };
  if (input.latestMessageAfter !== undefined && input.latestMessageAfter !== input.latestMessageBefore)
    return { kind: 'notify-message' };
  return { kind: 'quiet' };
}

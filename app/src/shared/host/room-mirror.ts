// 部屋の回答 → `HostRepository` の 1 件の `StoredResponse`（`pid:"room"`）。管理画面・`pull`・CSV・集計は、これをそのまま読む。
// 回答ファイルの取り込み（`importAnswers`）を使う：定義に合わないものは、ここで落ちる。
import { ANSWERS_FORMAT, type AnswersDoc, importAnswers } from '../answers';
import type { Survey } from '../survey';
import { ROOM_PID } from './ids';
import type { RoomSnapshot } from './room';
import type { StoredResponse, StoredSurvey } from './types';

export function mirrorOf(stored: StoredSurvey, survey: Survey, room: RoomSnapshot): StoredResponse {
  const entries = Object.values(room.answers).map((a) => a.entry);
  const doc: AnswersDoc = {
    format: ANSWERS_FORMAT,
    survey: { id: survey.id, title: survey.title, round: survey.round },
    // 提出したときだけ「完了」（必須が足りなければ、`buildAnswersDoc` が partial にする）
    status: room.submittedAt === null ? 'partial' : 'complete',
    // 取り込みは、`progress` を見ない
    progress: {
      total: 0,
      requiredMissing: 0,
      answered: 0,
      unknown: 0,
      declined: 0,
      partial: 0,
      unanswered: 0,
      skipped: 0,
    },
    respondent: room.contributors.length > 0 ? { name: room.contributors.join('、').slice(0, 200) } : undefined,
    startedAt: room.startedAt,
    updatedAt: room.updatedAt,
    exportedAt: room.updatedAt,
    answers: entries,
  };
  return {
    surveyId: stored.id,
    pid: ROOM_PID,
    sheet: importAnswers(survey, doc).sheet,
    startedAt: room.startedAt,
    updatedAt: room.updatedAt,
    submittedAt: room.submittedAt,
  };
}

// 部屋の回答 → `HostRepository` の 1 件の `StoredResponse`（`pid:"room"`）。管理画面・`pull`・CSV・集計は、これをそのまま読む。
// 回答の取り込み（`importEntries`）を使う：定義に合わないものは、ここで落ちる。
import { emptySheet, importEntries } from '../answers';
import type { Survey } from '../survey';
import { ROOM_PID } from './ids';
import type { RoomSnapshot } from './room';
import type { StoredResponse, StoredSurvey } from './types';

export function mirrorOf(stored: StoredSurvey, survey: Survey, room: RoomSnapshot): StoredResponse {
  const entries = Object.values(room.answers).map((a) => a.entry);
  const sheet = {
    ...emptySheet(),
    answers: importEntries(survey, entries).answers,
    respondent: room.contributors.join('、').slice(0, 200),
    startedAt: room.startedAt,
    updatedAt: room.updatedAt,
    // 提出したときだけ「完了」
    finished: room.submittedAt !== null,
  };
  return {
    surveyId: stored.id,
    pid: ROOM_PID,
    sheet,
    startedAt: room.startedAt,
    updatedAt: room.updatedAt,
    submittedAt: room.submittedAt,
  };
}

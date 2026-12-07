// 共同回答の部屋への知らせ：公開・定義の差し替え・状態・期限の変更・削除のあと、「共同回答なら」部屋に知らせる（1 か所）。
// 管理 API と MCP の両方の入口が、これを使う（入口ごとに書くと、知らせ忘れが起きる）。
import type { SurveyId } from '../ids';
import type { Result } from '../result';
import type { HostError } from './errors';
import type { HostCore } from './ports';
import { removeSurvey } from './publish';
import type { RoomPort } from './room';
import type { StoredSurvey } from './types';

export type RoomNotifier = Pick<RoomPort, 'surveyChanged'>;

/** 変えたあとのアンケート（`share` を持つ）。共同回答なら、部屋に知らせる */
export async function notifyRoomChanged(
  rooms: RoomNotifier,
  survey: Pick<StoredSurvey, 'id' | 'share'>,
): Promise<void> {
  if (survey.share === 'collaborate') await rooms.surveyChanged(survey.id);
}

/** 削除：消す前の `share` を持っておいて、消したあとに知らせる（消えたあとは、`share` を読めない） */
export async function removeSurveyAndNotify(
  core: HostCore,
  rooms: RoomNotifier,
  id: SurveyId,
  confirm: string | undefined,
): Promise<Result<true, HostError>> {
  const before = await core.repo.getSurvey(id);
  const removed = await removeSurvey(core, id, confirm);
  if (removed.ok && before !== undefined) await notifyRoomChanged(rooms, before);
  return removed;
}

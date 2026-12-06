// 保存された定義を、検査済みの `Survey` にする。公開のときに `parseSurvey` を通した定義だけが、保存されている。
import { invariant } from '../result';
import { parseSurvey, type Survey } from '../survey';
import type { StoredSurvey } from './types';

export function surveyOf(stored: StoredSurvey): Survey {
  const parsed = parseSurvey(stored.definition);
  invariant(parsed.ok, `保存されたアンケート ${stored.id} の定義が、検査を通りません`);
  return parsed.value.survey;
}

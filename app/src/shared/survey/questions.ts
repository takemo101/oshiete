// 質問の引き当て。質問 id → 質問の索引は、定義ごとに 1 回だけ作る（定義は不変）。
import type { Question, Survey } from './types';

const indexes = new WeakMap<Survey, ReadonlyMap<string, Question>>();

/**
 * 質問 id → 質問（info も含む）。キーが `string` なのは、外から来た id（回答ファイル・HTTP の本文）で、そのまま引くため
 * （引いて見つからなければ、定義にない id）。同じ定義には、同じ索引を返す。
 */
export function questionIndex(survey: Survey): ReadonlyMap<string, Question> {
  let index = indexes.get(survey);
  if (index === undefined) {
    index = new Map(survey.questions.map((q): [string, Question] => [q.id, q]));
    indexes.set(survey, index);
  }
  return index;
}

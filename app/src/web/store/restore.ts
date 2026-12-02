// 起動時の、前回の続きの復元。
import { type Answer, type AnswerSheet, adoptAnswers, emptySheet, type QuestionId } from '../../shared';
import type { AppDeps } from './state';

export interface Restored {
  readonly sheet: AnswerSheet;
  readonly sent: Readonly<Record<string, Answer>>;
  readonly cur: QuestionId | null;
  readonly started: boolean;
  readonly notice: string | null;
}

/** 前回の続き。定義が変わっていれば、同じ id で形が合う回答だけを引き継ぐ。なければ、prefill。どちらもなければ、空 */
export function restore(deps: AppDeps): Restored {
  const { saved, survey, hash } = deps;
  if (!saved) return { sheet: deps.prefill ?? emptySheet(), sent: {}, cur: null, started: false, notice: null };
  const changed = saved.hash !== null && saved.hash !== hash;
  const cur = survey.questions.find((q) => q.id === saved.last)?.id ?? null;
  return {
    sheet: changed ? adoptAnswers(survey, saved.sheet) : saved.sheet,
    sent: saved.sent ?? {},
    cur,
    started: saved.started,
    notice: changed ? 'アンケートの内容が更新されたため、答えた内容のうち、引き継げるものだけを残しました。' : null,
  };
}

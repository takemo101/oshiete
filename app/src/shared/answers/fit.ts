// 回答ファイルが、定義に合うか（取り込み・digest の「定義との不一致」が、同じ判定を使う。文面は、それぞれの側に置く）。
import { isAnswerable } from '../survey/kinds';
import { questionIndex } from '../survey/questions';
import type { AnswerableQuestion, Survey } from '../survey/types';
import type { AnswerEntry, AnswersDoc } from './types';

/** 回答 1 件と定義の合い方。`fits` だけが、取り込める */
export type EntryFit =
  | { readonly kind: 'fits'; readonly question: AnswerableQuestion }
  /** 定義にない id（info も、答える質問ではないので、これ） */
  | { readonly kind: 'unknown-id' }
  /** 質問の型が違う */
  | { readonly kind: 'type-mismatch'; readonly question: AnswerableQuestion };

export interface Fit {
  /** 回答ファイルのアンケート id が、定義と違う */
  readonly surveyMismatch: boolean;
  /** 回答を書き出したときの定義のハッシュが、いまの定義（`hash`）と違う（どちらかが無ければ、違いとは言えない） */
  readonly hashMismatch: boolean;
  /** 回答ファイルの順 */
  readonly entries: readonly { readonly entry: AnswerEntry; readonly fit: EntryFit }[];
}

/** 回答ファイルと定義の合い方。`hash` は、いまの定義のハッシュ（なければ、ハッシュの違いは見ない） */
export function fitOf(survey: Survey, doc: AnswersDoc, hash?: string): Fit {
  return {
    surveyMismatch: doc.survey.id !== survey.id,
    hashMismatch: Boolean(hash && doc.survey.hash && doc.survey.hash !== hash),
    entries: fitEntries(survey, doc.answers),
  };
}

/** 回答 1 件ずつの、定義との合い方（回答ファイルの順） */
export function fitEntries(survey: Survey, entries: readonly AnswerEntry[]): Fit['entries'] {
  const questions = questionIndex(survey);
  return entries.map((entry) => {
    const q = questions.get(entry.id);
    if (q === undefined || !isAnswerable(q)) return { entry, fit: { kind: 'unknown-id' } };
    return {
      entry,
      fit: q.type === entry.type ? { kind: 'fits', question: q } : { kind: 'type-mismatch', question: q },
    };
  });
}

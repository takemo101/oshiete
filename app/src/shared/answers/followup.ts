// 回答から、聞き直す質問だけの、次回用の定義を作る（`oshiete followup` の、純粋な部分。ファイル・画像のパスは cli が扱う）。
import { SURVEY_ID_MAX } from '../ids';
import { isObject, type JsonObject } from '../json';
import { computeVisible, conditionRefs } from '../survey/condition';
import { isAnswerable } from '../survey/kinds';
import { questionIndex } from '../survey/questions';
import type { Condition, Survey } from '../survey/types';
import { importAnswers } from './import';
import { statusOf } from './status';
import type { AnswerStatus, AnswersDoc } from './types';

/** 聞き直す状態：答えが空だった（未回答・わからない・答えたくない）か、途中 */
const KEEP_STATUS: readonly AnswerStatus[] = ['unanswered', 'unknown', 'declined', 'partial'];
const NOTE = '前回、答えが空だった（わからない）質問の、聞き直しです。';

export interface Followup {
  /** 次回用の定義（生の JSON。画像のパスは、元の定義のまま） */
  readonly definition: JsonObject;
  readonly id: string;
  readonly round: number;
  readonly parent: { readonly id: string; readonly round: number };
  /** 聞き直す質問の id（定義の順） */
  readonly ids: readonly string[];
  /** 表示されて、答えがあった質問の数 */
  readonly answered: number;
}

const without = (o: JsonObject, key: string): JsonObject =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

/**
 * 聞き直す質問だけの定義。残す質問：いまの定義で表示される質問のうち、答えが空のもの（info・非表示の質問は残さない）。
 * 残した質問・節の `showIf` が、残さなかった質問を参照していたら、その `showIf` を外す。無ければ null（すべてに答えがあった）。
 * `raw` は `survey` の元の JSON（`parseSurvey` を通ったもの）。
 */
export function followupDefinition(raw: JsonObject, survey: Survey, doc: AnswersDoc): Followup | null {
  const { sheet } = importAnswers(survey, doc);
  const visible = computeVisible(survey, sheet);
  const shown = survey.questions.filter((q) => isAnswerable(q) && visible[q.id]);
  const keep = new Set<string>(
    shown.filter((q) => KEEP_STATUS.includes(statusOf(q, sheet.answers[q.id]))).map((q) => q.id),
  );
  if (keep.size === 0) return null;

  const questions = questionIndex(survey);
  const dropRefs = (cond: Condition | undefined): boolean => conditionRefs(cond).some((id) => !keep.has(id));
  const rawSections: readonly unknown[] = Array.isArray(raw.sections) ? raw.sections : [{ questions: raw.questions }];
  const sections: JsonObject[] = [];
  rawSections.forEach((rs, i) => {
    if (!isObject(rs)) return;
    const kept = (Array.isArray(rs.questions) ? rs.questions : [])
      .filter((q): q is JsonObject => isObject(q) && typeof q.id === 'string' && keep.has(q.id))
      .map((q) => (dropRefs(questions.get(String(q.id))?.showIf) ? without(q, 'showIf') : q));
    if (kept.length === 0) return;
    const section = without(rs, 'round');
    sections.push({
      ...(dropRefs(survey.sections[i]?.showIf) ? without(section, 'showIf') : section),
      questions: kept,
    });
  });

  const baseId = survey.id.replace(/-r\d+$/, '');
  const round = survey.round + 1;
  const suffix = `-r${round}`;
  const id = baseId.slice(0, SURVEY_ID_MAX - suffix.length).replace(/-+$/, '') + suffix;
  const { questions: _questions, estimateMinutes: _estimate, ...rest } = raw;
  const parent = { id: survey.id, round: survey.round };
  return {
    definition: {
      ...rest,
      id,
      round,
      parent,
      description: survey.description.trim() ? `${NOTE}\n\n${survey.description}` : NOTE,
      sections,
    },
    id,
    round,
    parent,
    ids: [...keep],
    answered: shown.length - keep.size,
  };
}

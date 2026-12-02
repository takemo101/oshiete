// 回答シート → 回答ファイルの中身（`oshiete.answers/1`）。キーの並びは、旧実装と同じ（回答ファイルの JSON が、同じ並びになる）。
import { isString } from '../json';
import { computeVisible } from '../survey/condition';
import { isAnswerable, kindOf } from '../survey/kinds';
import type { Question, Survey } from '../survey/types';
import { invalidOf, isSatisfied, statusOf } from './status';
import type { Answer, AnswerEntry, AnswerSheet, AnswerStatus, AnswersDoc } from './types';

export const ANSWERS_FORMAT = 'oshiete.answers/1';

type Counts = Record<AnswerStatus, number>;

/** 状態ごとの件数（キーの並びは、回答ファイルの `progress` と同じ） */
export function tally(
  statuses: readonly AnswerStatus[],
): Pick<AnswersDoc['progress'], 'answered' | 'unknown' | 'declined' | 'partial' | 'unanswered' | 'skipped'> {
  const count: Counts = { answered: 0, unknown: 0, declined: 0, partial: 0, unanswered: 0, skipped: 0 };
  for (const s of statuses) count[s]++;
  const { answered, unknown, declined, partial, unanswered, skipped } = count;
  return { answered, unknown, declined, partial, unanswered, skipped };
}

function entryOf(q: Question, sectionTitle: string, visible: boolean, a: Answer | undefined): AnswerEntry {
  const kind = kindOf(q);
  const status: AnswerStatus = visible ? statusOf(q, a) : 'skipped';
  const hasValue = (status === 'answered' || status === 'partial') && a !== undefined;
  const extras = visible && a ? kind.extras(q, a) : {};
  return {
    id: q.id,
    section: sectionTitle || undefined,
    type: q.type,
    question: q.title,
    status,
    value: hasValue ? kind.clean(q, a) : undefined,
    text: hasValue ? kind.textOf(q, a) : undefined,
    invalid: status === 'partial' ? (invalidOf(q, a) ?? undefined) : undefined,
    other: hasValue && isString(a.other) && a.other.trim() ? a.other.trim() : undefined,
    comment: visible && a && isString(a.comment) && a.comment.trim() ? a.comment.trim() : undefined,
    notes: extras.notes,
    pins: extras.pins,
  };
}

/** 回答シートを、回答ファイルの中身にする。条件で隠れた質問は `skipped`。info は含めない */
export function buildAnswersDoc(s: Survey, sheet: AnswerSheet, opts: { hash?: string; now?: string } = {}): AnswersDoc {
  const visible = computeVisible(s, sheet);
  const entries: AnswerEntry[] = [];
  let requiredMissing = 0;
  for (const section of s.sections) {
    for (const q of section.questions) {
      if (!isAnswerable(q)) continue;
      const entry = entryOf(q, section.title, visible[q.id] === true, sheet.answers[q.id]);
      if (visible[q.id] && q.required && !isSatisfied(entry.status)) requiredMissing++;
      entries.push(entry);
    }
  }
  const counts = tally(entries.map((e) => e.status));
  const respondent = sheet.respondent.trim();
  return {
    format: ANSWERS_FORMAT,
    survey: {
      id: s.id,
      title: s.title,
      round: s.round,
      hash: opts.hash || undefined,
      version: s.version !== '1' ? s.version : undefined,
    },
    respondent: respondent ? { name: respondent } : undefined,
    status: sheet.finished && requiredMissing === 0 ? 'complete' : 'partial',
    progress: { total: entries.length - counts.skipped, requiredMissing, ...counts },
    startedAt: sheet.startedAt || undefined,
    updatedAt: sheet.updatedAt || undefined,
    exportedAt: opts.now || new Date().toISOString(),
    answers: entries,
  };
}

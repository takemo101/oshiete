// 回答ファイル／古い回答 → 今の定義に合う回答シート。合わないものは、取り込まずに知らせる（例外にしない）。
import { isString } from '../json';
import { fitOpinions, isAnswerable, kindOf } from '../survey/kinds';
import type { Survey } from '../survey/types';
import { type Fit, fitEntries, fitOf } from './fit';
import { emptySheet } from './sheet';
import type { Answer, AnswerEntry, AnswerSheet, AnswersDoc, ImportResult } from './types';

/** 回答ファイル → 回答シート。survey に無い質問・型が違う質問は、取り込まず、`ignored` に入れる */
export function importAnswers(s: Survey, doc: AnswersDoc, hash?: string): ImportResult {
  const fit = fitOf(s, doc, hash);
  const { answers, ignored } = adoptEntries(fit.entries);
  const sheet: AnswerSheet = {
    ...emptySheet(),
    answers,
    respondent: doc.respondent?.name ?? '',
    startedAt: doc.startedAt ?? null,
    updatedAt: doc.updatedAt ?? null,
    finished: doc.status === 'complete',
  };
  return { sheet, ignored, surveyMismatch: fit.surveyMismatch, hashMismatch: fit.hashMismatch };
}

/** 回答の 1 件ずつ（回答ファイルの `answers`）を、定義に合うものだけ、回答にする。合わないものは `ignored` */
export function importEntries(
  s: Survey,
  entries: readonly AnswerEntry[],
): { readonly answers: Record<string, Answer>; readonly ignored: string[] } {
  return adoptEntries(fitEntries(s, entries));
}

function adoptEntries(fits: Fit['entries']): { answers: Record<string, Answer>; ignored: string[] } {
  const answers: Record<string, Answer> = {};
  const ignored: string[] = [];
  for (const { entry: e, fit: f } of fits) {
    if (f.kind !== 'fits') {
      ignored.push(e.id);
      continue;
    }
    const q = f.question;
    const a: Answer = {
      ...(e.status === 'unknown' || e.status === 'declined' ? { pass: e.status } : {}),
      ...(e.value !== undefined ? { value: e.value } : {}),
      ...(e.other !== undefined ? { other: e.other } : {}),
      ...(e.comment !== undefined ? { comment: e.comment } : {}),
      ...(q.type === 'compare' ? fitOpinions(q, e.notes, e.pins) : {}),
    };
    if (Object.keys(a).length) answers[q.id] = a;
  }
  return { answers, ignored };
}

/**
 * 定義が更新されたあと、前の回答のうち、今の定義に合うものだけを残す（localStorage の引き継ぎ用）。
 * 値の形が、質問の種類・選択肢に合うものだけ。補足・pass・（compare の）案ごとの意見とピンは、質問が残っていれば残す。
 */
export function adoptAnswers(s: Survey, sheet: AnswerSheet): AnswerSheet {
  const answers: Record<string, Answer> = {};
  for (const q of s.questions) {
    const a = sheet.answers[q.id];
    if (!a || !isAnswerable(q)) continue;
    const fits = a.value !== undefined && kindOf(q).fits(q, a.value);
    const adopted: Answer = {
      ...(fits ? { value: a.value } : {}),
      ...(fits && isString(a.other) ? { other: a.other } : {}),
      ...(isString(a.comment) ? { comment: a.comment } : {}),
      ...(a.pass ? { pass: a.pass } : {}),
      ...(q.type === 'compare' ? fitOpinions(q, a.notes, a.pins) : {}),
    };
    if (Object.keys(adopted).length) answers[q.id] = adopted;
  }
  return { ...sheet, answers };
}

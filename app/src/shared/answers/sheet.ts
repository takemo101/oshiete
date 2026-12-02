// 回答シート（AnswerSheet）の操作。すべて不変（新しい値を返す）。画面のストアは、これを通して、規則を守る。

import type { QuestionId } from '../ids';
import { isFilled } from '../json';
import type { Answer, AnswerSheet, PassKind } from './types';

export const emptySheet = (): AnswerSheet => ({
  answers: {},
  respondent: '',
  startedAt: null,
  updatedAt: null,
  finished: false,
});

const isEmptyValue = (v: unknown): boolean =>
  v === undefined ||
  v === '' ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0);

const isBlank = (s: string | undefined): boolean => s === undefined || s.trim() === '';

/** 空の項目を持たない回答にする（notes は、空の文を除く） */
function tidy(a: Answer): Answer {
  const notes = a.notes ? Object.fromEntries(Object.entries(a.notes).filter(([, text]) => text !== '')) : undefined;
  return {
    ...(isEmptyValue(a.value) ? {} : { value: a.value }),
    ...(isBlank(a.other) ? {} : { other: a.other }),
    ...(isBlank(a.comment) ? {} : { comment: a.comment }),
    ...(a.pass ? { pass: a.pass } : {}),
    ...(notes && Object.keys(notes).length > 0 ? { notes } : {}),
    ...(a.pins && a.pins.length > 0 ? { pins: a.pins } : {}),
  };
}

const withAnswers = (sheet: AnswerSheet, answers: Readonly<Record<string, Answer>>, now: string): AnswerSheet => ({
  ...sheet,
  answers,
  startedAt: sheet.startedAt ?? now,
  updatedAt: now,
  finished: false,
});

const replaceAnswer = (sheet: AnswerSheet, qid: QuestionId, next: Answer, now: string): AnswerSheet => {
  const { [qid]: _removed, ...rest } = sheet.answers;
  return withAnswers(sheet, Object.keys(next).length > 0 ? { ...rest, [qid]: next } : rest, now);
};

/**
 * 回答の一部を直す。`patch` に書いたキーだけが変わる（`undefined`・空の値・空白だけの文は、その項目を消す）。
 * 値（`value`）か「その他」の文を入れると、`pass`（わからない・答えたくない）は外れる。
 * `notes`・`pins` は、まるごと置き換える。何も残らなければ、その質問の回答を消す。
 */
export function withAnswer(
  sheet: AnswerSheet,
  qid: QuestionId,
  patch: Partial<Answer>,
  now: string = new Date().toISOString(),
): AnswerSheet {
  const prev = sheet.answers[qid];
  const merged: Answer = { ...prev, ...patch };
  const fillsAnswer = ('value' in patch && !isEmptyValue(patch.value)) || ('other' in patch && !isBlank(patch.other));
  const next = tidy('pass' in patch || !fillsAnswer ? merged : { ...merged, pass: undefined });
  return replaceAnswer(sheet, qid, next, now);
}

/** 「わからない」「答えたくない」を付ける。null で外す。値は、そのまま残る（pass が優先される） */
export function withPass(
  sheet: AnswerSheet,
  qid: QuestionId,
  kind: PassKind | null,
  now: string = new Date().toISOString(),
): AnswerSheet {
  return replaceAnswer(sheet, qid, tidy({ ...sheet.answers[qid], pass: kind ?? undefined }), now);
}

export const withRespondent = (sheet: AnswerSheet, name: string): AnswerSheet => ({ ...sheet, respondent: name });

export const withFinished = (sheet: AnswerSheet, finished: boolean): AnswerSheet => ({ ...sheet, finished });

/** 何か 1 つでも、答え（pass・値・その他・補足）があるか。画面を閉じるときの警告に使う */
export function hasAnyAnswer(sheet: AnswerSheet): boolean {
  return Object.values(sheet.answers).some(
    (a) => a.pass !== undefined || isFilled(a.value) || isFilled(a.other) || isFilled(a.comment),
  );
}

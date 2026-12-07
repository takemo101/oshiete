// 回答の一覧の応答の型と parse。
import { asString, isRecord, oneOf, optionalList, optionalString, parseList } from './parse';

export interface DocAnswer {
  readonly id: string;
  readonly section: string | undefined;
  readonly question: string;
  readonly status: string;
  readonly text: string;
  readonly other: string | undefined;
  readonly comment: string | undefined;
  readonly notes: readonly { readonly option: string; readonly text: string }[];
  readonly pins: readonly { readonly where: string; readonly text: string }[];
}

export interface ResponseDoc {
  /** 回答者が自分で書いた名前（任意） */
  readonly respondentName: string | undefined;
  readonly answers: readonly DocAnswer[];
}

export type ResponseStatus = 'submitted' | 'partial';

export interface ResponseRow {
  readonly rid: string;
  readonly status: ResponseStatus;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly doc: ResponseDoc;
  /** 共同回答：書いた人の名前（新しい順・重複なし）。配布では、空 */
  readonly contributors: readonly string[];
  /** 招待のアンケートだけ：招待した名前（記名） */
  readonly name: string | undefined;
}

function parseNotes(v: unknown): { readonly option: string; readonly text: string }[] | undefined {
  if (v === undefined) return [];
  if (!isRecord(v)) return undefined;
  const out: { option: string; text: string }[] = [];
  for (const [option, text] of Object.entries(v)) {
    if (typeof text !== 'string') return undefined;
    out.push({ option, text });
  }
  return out;
}

function parseDocAnswer(v: unknown): DocAnswer | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const question = asString(v.question);
  const status = asString(v.status);
  const text = optionalString(v.text);
  const section = optionalString(v.section);
  const other = optionalString(v.other);
  const comment = optionalString(v.comment);
  const notes = parseNotes(v.notes);
  const pins = optionalList(v.pins, (p) => {
    if (!isRecord(p)) return undefined;
    const pinText = asString(p.text);
    const where = asString(p.where) ?? '';
    return pinText === undefined ? undefined : { where, text: pinText };
  });
  if (
    id === undefined ||
    question === undefined ||
    status === undefined ||
    text === null ||
    section === null ||
    other === null ||
    comment === null ||
    notes === undefined ||
    pins === undefined
  ) {
    return undefined;
  }
  return { id, section, question, status, text: text ?? '', other, comment, notes, pins };
}

function parseResponseDoc(v: unknown): ResponseDoc | undefined {
  if (!isRecord(v)) return undefined;
  const answers = parseList(v.answers, parseDocAnswer);
  const respondentName = isRecord(v.respondent) ? asString(v.respondent.name) : undefined;
  return answers === undefined ? undefined : { respondentName, answers };
}

function parseResponseRow(v: unknown): ResponseRow | undefined {
  if (!isRecord(v)) return undefined;
  const rid = asString(v.rid);
  const status = oneOf(['submitted', 'partial'] as const, v.status);
  const updatedAt = asString(v.updatedAt);
  const submittedAt = v.submittedAt === null || v.submittedAt === undefined ? null : asString(v.submittedAt);
  const doc = parseResponseDoc(v.doc);
  // 共同回答だけが持つ。無い・形が違うときは、空（これだけで、一覧を失敗にしない）
  const contributors = Array.isArray(v.contributors)
    ? v.contributors.filter((name): name is string => typeof name === 'string' && name !== '')
    : [];
  return rid === undefined ||
    status === undefined ||
    updatedAt === undefined ||
    submittedAt === undefined ||
    doc === undefined
    ? undefined
    : { rid, status, updatedAt, submittedAt, doc, contributors, name: asString(v.name) };
}

export function parseResponses(v: unknown): readonly ResponseRow[] | undefined {
  return isRecord(v) ? parseList(v.responses, parseResponseRow) : undefined;
}

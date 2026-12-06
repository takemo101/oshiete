// 保存の境界：`StoredSurvey`・`StoredResponse` ⇄ 保存先の行（D1 の行・ファイルの JSON）。保存先が、同じ形（snake_case の平らな行）を使う。
// 読むときは、境界で parse して型つきにする。読めない行は、保存先の破損（Defect）として、止める。
import { z } from 'zod';
import type { AnswerSheet } from '../answers';
import { asSurveyHash, parseOptionId, parseSurveyId, toPercent } from '../ids';
import { invariant } from '../result';
import { PUBLISH_STATUSES, parseStoredPid, SHARES } from './ids';
import type { StoredResponse, StoredSurvey } from './types';

export interface SurveyRow {
  readonly id: string;
  readonly title: string;
  readonly share: string;
  /** 定義の JSON 文字列 */
  readonly definition: string;
  readonly hash: string;
  readonly status: string;
  readonly close_message: string;
  readonly deadline: string | null;
  readonly password_hash: string | null;
  readonly password_version: number;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ResponseRow {
  readonly survey_id: string;
  readonly pid: string;
  /** 回答シートの JSON 文字列 */
  readonly sheet: string;
  readonly started_at: string;
  readonly updated_at: string;
  readonly submitted_at: string | null;
}

export const surveyToRow = (s: StoredSurvey): SurveyRow => ({
  id: s.id,
  title: s.title,
  share: s.share,
  definition: JSON.stringify(s.definition),
  hash: s.hash,
  status: s.status,
  close_message: s.closeMessage,
  deadline: s.deadline,
  password_hash: s.passwordHash,
  password_version: s.passwordVersion,
  created_at: s.createdAt,
  updated_at: s.updatedAt,
});

export const responseToRow = (r: StoredResponse): ResponseRow => ({
  survey_id: r.surveyId,
  pid: r.pid,
  sheet: JSON.stringify(r.sheet),
  started_at: r.startedAt,
  updated_at: r.updatedAt,
  submitted_at: r.submittedAt,
});

const RowSchema = z.object({
  id: z.string(),
  title: z.string(),
  share: z.enum(SHARES),
  definition: z.string(),
  hash: z.string(),
  status: z.enum(PUBLISH_STATUSES),
  close_message: z.string(),
  deadline: z.string().nullable(),
  password_hash: z.string().nullable(),
  password_version: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
});

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (fault) {
    invariant(false, `保存された${what}が、JSON として読めません（${fault instanceof Error ? fault.message : fault}）`);
  }
}

export function surveyFromRow(row: unknown): StoredSurvey {
  const r = RowSchema.safeParse(row);
  invariant(
    r.success,
    `保存されたアンケートの行が、読めません（${r.error?.issues.map((i) => i.path.join('.')).join('、')}）`,
  );
  const id = parseSurveyId(r.data.id);
  invariant(id.ok, `保存されたアンケートの id が、正しくありません: ${r.data.id}`);
  return {
    id: id.value,
    title: r.data.title,
    share: r.data.share,
    definition: parseJson(r.data.definition, 'アンケートの定義'),
    hash: asSurveyHash(r.data.hash),
    status: r.data.status,
    closeMessage: r.data.close_message,
    deadline: r.data.deadline,
    passwordHash: r.data.password_hash,
    passwordVersion: r.data.password_version,
    createdAt: r.data.created_at,
    updatedAt: r.data.updated_at,
  };
}

/* ---------- 回答シート ---------- */

const optionId = z.string().transform((s, ctx) => {
  const parsed = parseOptionId(s);
  if (parsed.ok) return parsed.value;
  ctx.addIssue({ code: 'custom', message: parsed.errors.join(' ') });
  return z.NEVER;
});

const PinSchema = z.object({
  opt: optionId,
  block: z.number().int().min(0),
  x: z.number().transform(toPercent),
  y: z.number().transform(toPercent),
  text: z.string(),
});

const AnswerSchema = z.object({
  value: z
    .union([
      z.string(),
      z.number(),
      z.array(z.string()),
      z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())])),
    ])
    .optional(),
  other: z.string().optional(),
  comment: z.string().optional(),
  pass: z.enum(['unknown', 'declined']).optional(),
  notes: z.record(z.string(), z.string()).optional(),
  pins: z.array(PinSchema).optional(),
});

const SheetSchema = z.object({
  answers: z.record(z.string(), AnswerSchema),
  respondent: z.string(),
  startedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  finished: z.boolean(),
});

function sheetOf(text: string): AnswerSheet {
  const raw = parseJson(text, '回答');
  const r = SheetSchema.safeParse(raw);
  invariant(r.success, '保存された回答シートが、読めません');
  return r.data;
}

const ResponseRowSchema = z.object({
  survey_id: z.string(),
  pid: z.string(),
  sheet: z.string(),
  started_at: z.string(),
  updated_at: z.string(),
  submitted_at: z.string().nullable(),
});

export function responseFromRow(row: unknown): StoredResponse {
  const r = ResponseRowSchema.safeParse(row);
  invariant(r.success, '保存された回答の行が、読めません');
  const surveyId = parseSurveyId(r.data.survey_id);
  const pid = parseStoredPid(r.data.pid);
  invariant(surveyId.ok && pid.ok, '保存された回答の id が、正しくありません');
  return {
    surveyId: surveyId.value,
    pid: pid.value,
    sheet: sheetOf(r.data.sheet),
    startedAt: r.data.started_at,
    updatedAt: r.data.updated_at,
    submittedAt: r.data.submitted_at,
  };
}

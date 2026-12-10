// 回答の一覧の応答の型と parse。回答の中身（`doc`）は、回答ファイルと同じ形（`AnswersDoc`）：共有の検査（parseAnswersDoc）で読む。
// 管理者の定義（`survey`）も、同じ応答に入っている：読めれば、回答を、質問の種類ごとの見せ方で出す（読めなければ、文字で出す）。
import { type AnswersDoc, parseAnswersDoc } from '../../shared/answers';
import { inspectSurvey, type Survey } from '../../shared/survey';
import { asString, isRecord, oneOf, parseList } from './parse';

export type ResponseStatus = 'submitted' | 'partial';

export interface ResponseRow {
  readonly rid: string;
  readonly status: ResponseStatus;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly doc: AnswersDoc;
  /** 共同回答：書いた人の名前（新しい順・重複なし）。配布では、空 */
  readonly contributors: readonly string[];
  /** 招待のアンケートだけ：招待した名前（記名） */
  readonly name: string | undefined;
}

export interface ResponseSet {
  /** 管理者の定義。読めなければ undefined（回答の値は、文字で出す） */
  readonly survey: Survey | undefined;
  readonly rows: readonly ResponseRow[];
}

function parseResponseRow(v: unknown): ResponseRow | undefined {
  if (!isRecord(v)) return undefined;
  const rid = asString(v.rid);
  const status = oneOf(['submitted', 'partial'] as const, v.status);
  const updatedAt = asString(v.updatedAt);
  const submittedAt = v.submittedAt === null || v.submittedAt === undefined ? null : asString(v.submittedAt);
  const doc = parseAnswersDoc(v.doc);
  // 共同回答だけが持つ。無い・形が違うときは、空（これだけで、一覧を失敗にしない）
  const contributors = Array.isArray(v.contributors)
    ? v.contributors.filter((name): name is string => typeof name === 'string' && name !== '')
    : [];
  return rid === undefined || status === undefined || updatedAt === undefined || submittedAt === undefined || !doc.ok
    ? undefined
    : { rid, status, updatedAt, submittedAt, doc: doc.value, contributors, name: asString(v.name) };
}

export function parseResponses(v: unknown): ResponseSet | undefined {
  if (!isRecord(v)) return undefined;
  const rows = parseList(v.responses, parseResponseRow);
  if (rows === undefined) return undefined;
  // 定義は、見せ方のためだけ：検査に通らなくても、一覧は失敗にしない
  const inspected = inspectSurvey(v.survey).result;
  return { survey: inspected.ok ? inspected.value : undefined, rows };
}

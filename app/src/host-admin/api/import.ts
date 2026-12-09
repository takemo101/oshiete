// 回答ファイルの取り込み（`POST /api/admin/surveys/:id/import`）の応答の型と parse。
import { asCount, asString, isRecord, oneOf, parseList } from './parse';

export const IMPORT_FILE_STATUSES = ['imported', 'duplicate', 'skipped'] as const;
export type ImportFileStatus = (typeof IMPORT_FILE_STATUSES)[number];

export interface ImportFile {
  readonly name: string;
  readonly status: ImportFileStatus;
  /** 回答者が自分で書いた名前（ファイルにあれば） */
  readonly respondent: string | undefined;
  /** 答えた質問の数 */
  readonly answered: number | undefined;
}

export interface ImportReport {
  readonly dryRun: boolean;
  readonly imported: number;
  readonly duplicates: number;
  readonly skipped: readonly { readonly name: string; readonly reason: string }[];
  readonly warnings: readonly { readonly name: string; readonly message: string }[];
  readonly files: readonly ImportFile[];
}

/** 無い・null は `undefined`。あって形が違うときは `null`（呼び出し側で失敗にする） */
const optional = <T>(v: unknown, parse: (x: unknown) => T | undefined): T | undefined | null =>
  v === undefined || v === null ? undefined : (parse(v) ?? null);

function parseImportFile(v: unknown): ImportFile | undefined {
  if (!isRecord(v)) return undefined;
  const name = asString(v.name);
  const status = oneOf(IMPORT_FILE_STATUSES, v.status);
  const respondent = optional(v.respondent, asString);
  const answered = optional(v.answered, asCount);
  return name === undefined || status === undefined || respondent === null || answered === null
    ? undefined
    : { name, status, respondent, answered };
}

function parseSkipped(v: unknown): { readonly name: string; readonly reason: string } | undefined {
  if (!isRecord(v)) return undefined;
  const name = asString(v.name);
  const reason = asString(v.reason);
  return name === undefined || reason === undefined ? undefined : { name, reason };
}

function parseWarning(v: unknown): { readonly name: string; readonly message: string } | undefined {
  if (!isRecord(v)) return undefined;
  const name = asString(v.name);
  const message = asString(v.message);
  return name === undefined || message === undefined ? undefined : { name, message };
}

export function parseImportReport(v: unknown): ImportReport | undefined {
  if (!isRecord(v) || v.ok !== true || typeof v.dryRun !== 'boolean') return undefined;
  const imported = asCount(v.imported);
  const duplicates = asCount(v.duplicates);
  const skipped = parseList(v.skipped, parseSkipped);
  const warnings = parseList(v.warnings, parseWarning);
  const files = parseList(v.files, parseImportFile);
  return imported === undefined ||
    duplicates === undefined ||
    skipped === undefined ||
    warnings === undefined ||
    files === undefined
    ? undefined
    : { dryRun: v.dryRun, imported, duplicates, skipped, warnings, files };
}

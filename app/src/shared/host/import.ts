// 回答ファイルの取り込み（管理者）：オフラインの HTML で集まった回答ファイル（`.md`・`.json`）を、配布（パスワード）のアンケートに、匿名の回答として足す。
// 取り込みの規則は、回答者の画面と同じ `shared/answers` の `parseAnswersFile`・`importAnswers`。ここは、その結果を保存する順序だけ。
// 重複の防止：`pid` を、ファイルの内容から決める（`imp_` ＋ SHA-256(正規化した本文) の先頭 32 桁）。同じファイルは、同じ `pid`＝書かずに `duplicates`。
// 1 つ不正でも、ほかは取り込む（`skipped`）。
import { importAnswers, parseAnswersFile } from '../answers';
import { isObject, isString } from '../json';
import { fail, ok, type Result } from '../result';
import { sha256Hex, utf8 } from './encoding';
import type { HostError } from './errors';
import { parseImportedPid } from './ids';
import type { HostCore } from './ports';
import { surveyOf } from './stored-survey';
import type { StoredResponse, StoredSurvey } from './types';

export const IMPORT_FILES_MAX = 200;
export const IMPORT_FILE_MAX_BYTES = 1024 * 1024;
const NAME_MAX = 255;
const RESPONDENT_MAX = 200;

export interface ImportFile {
  readonly name: string;
  readonly text: string;
}

export interface ImportBody {
  readonly files: readonly ImportFile[];
  readonly dryRun: boolean;
}

const invalid = (path: string, message: string): Result<never, HostError> =>
  fail({ kind: 'invalid-input', issues: [{ path, message }] });

/** 本文 `{files: [{name, text}], dryRun?}` を、境界で検査する。上限を超えたら `import-limit` */
export function parseImportBody(raw: unknown): Result<ImportBody, HostError> {
  if (!isObject(raw)) return invalid('', '本文が、JSON のオブジェクトではありません');
  const { files, dryRun } = raw;
  if (!Array.isArray(files) || files.length === 0) return invalid('files', 'ファイルの配列（1 つ以上）にしてください');
  if (dryRun !== undefined && typeof dryRun !== 'boolean') return invalid('dryRun', 'true か false にしてください');
  if (files.length > IMPORT_FILES_MAX) {
    return fail({ kind: 'import-limit', detail: `1 回に取り込めるのは ${IMPORT_FILES_MAX} ファイルまでです` });
  }
  const parsed: ImportFile[] = [];
  for (const [i, item] of files.entries()) {
    if (
      !isObject(item) ||
      !isString(item.name) ||
      !isString(item.text) ||
      item.name === '' ||
      item.name.length > NAME_MAX
    ) {
      return invalid(`files[${i}]`, `name（1〜${NAME_MAX} 字）と text（文字列）が必要です`);
    }
    if (utf8(item.text).length > IMPORT_FILE_MAX_BYTES) {
      return fail({
        kind: 'import-limit',
        detail: `${item.name}: 1 ファイルは ${IMPORT_FILE_MAX_BYTES / 1024 / 1024}MB までです`,
      });
    }
    parsed.push({ name: item.name, text: item.text });
  }
  return ok({ files: parsed, dryRun: dryRun === true });
}

export interface ImportReport {
  readonly dryRun: boolean;
  readonly imported: number;
  readonly duplicates: number;
  readonly skipped: readonly { readonly name: string; readonly reason: string }[];
  readonly warnings: readonly { readonly name: string; readonly message: string }[];
  readonly files: readonly {
    readonly name: string;
    readonly status: 'imported' | 'duplicate' | 'skipped';
    readonly respondent?: string;
    readonly answered?: number;
  }[];
}

/** 正規化：BOM・改行の違い（CRLF）・前後の空白は、同じファイルとして扱う */
const normalized = (text: string): string =>
  text
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .trim();

const validTime = (v: string | null | undefined, fallback: string): string =>
  v !== undefined && v !== null && !Number.isNaN(Date.parse(v)) ? v.slice(0, 40) : fallback;

/** 取り込めるアンケートか（配布＋パスワードだけ。状態・期限は、問わない） */
export function importTarget(survey: StoredSurvey): Result<StoredSurvey, HostError> {
  if (survey.share === 'collaborate') return fail({ kind: 'import-unsupported', reason: 'collaborate' });
  if (survey.access === 'invite') return fail({ kind: 'import-unsupported', reason: 'invite' });
  return ok(survey);
}

export async function importAnswerFiles(
  core: HostCore,
  stored: StoredSurvey,
  files: readonly ImportFile[],
  opts: { readonly dryRun: boolean },
): Promise<Result<ImportReport, HostError>> {
  const target = importTarget(stored);
  if (!target.ok) return target;
  const survey = surveyOf(stored);
  const now = core.clock.now();
  // 重複の判定：すでにある回答（1 回の問い合わせ）と、この要求の中で先に出たファイル
  const seen = new Set((await core.repo.listResponseMarks(stored.id)).map((m) => m.pid));

  const skipped: { name: string; reason: string }[] = [];
  const warnings: { name: string; message: string }[] = [];
  const results: ImportReport['files'][number][] = [];
  const toWrite: StoredResponse[] = [];
  let imported = 0;
  let duplicates = 0;
  const skip = (name: string, reason: string): void => {
    skipped.push({ name, reason });
    results.push({ name, status: 'skipped' });
  };

  for (const file of files) {
    const doc = parseAnswersFile(file.text);
    if (!doc.ok) {
      skip(file.name, doc.errors.join(''));
      continue;
    }
    const result = importAnswers(survey, doc.value, stored.hash);
    if (result.surveyMismatch) {
      skip(file.name, '別のアンケートの回答ファイルです');
      continue;
    }
    const answered = Object.keys(result.sheet.answers).length;
    if (answered === 0) {
      skip(
        file.name,
        result.ignored.length > 0
          ? '定義に合う回答がありません（すべて、取り込めない回答です）'
          : '取り込める回答がありません',
      );
      continue;
    }
    const pid = parseImportedPid(`imp_${(await sha256Hex(normalized(file.text))).slice(0, 32)}`);
    if (!pid.ok) throw new Error('SHA-256 から作った pid が、形に合いません');
    const respondent = result.sheet.respondent.slice(0, RESPONDENT_MAX);
    if (seen.has(pid.value)) {
      duplicates++;
      results.push({ name: file.name, status: 'duplicate', respondent, answered });
      continue;
    }
    seen.add(pid.value);
    if (result.hashMismatch)
      warnings.push({
        name: file.name,
        message: 'アンケートの内容が、回答したときから変わっています（合う回答だけ取り込みました）',
      });
    if (result.ignored.length > 0) {
      warnings.push({
        name: file.name,
        message: `定義に合わない回答は、取り込んでいません: ${result.ignored.join('、')}`,
      });
    }
    if (!opts.dryRun) {
      const startedAt = validTime(result.sheet.startedAt, now);
      const updatedAt = validTime(result.sheet.updatedAt, now);
      toWrite.push({
        surveyId: stored.id,
        pid: pid.value,
        sheet: { ...result.sheet, respondent, startedAt, updatedAt },
        startedAt,
        updatedAt,
        // 提出済みのファイル（`complete`）は、提出済みとして入れる
        submittedAt: result.sheet.finished ? validTime(doc.value.updatedAt ?? doc.value.exportedAt, now) : null,
      });
    }
    imported++;
    results.push({ name: file.name, status: 'imported', respondent, answered });
  }
  // まとめて 1 回で書く（D1 の呼び出しを抑える。途中で失敗したら、何も書かれない）
  if (!opts.dryRun) await core.repo.putResponses(toWrite);
  return ok({ dryRun: opts.dryRun, imported, duplicates, skipped, warnings, files: results });
}

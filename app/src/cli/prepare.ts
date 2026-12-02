// 入力ファイル（定義・回答）の読み込み・検査・画像の埋め込みと、出力ファイルの書き込み。コマンドが共通に使う（読めないときは、日本語の失敗）。
import fs from 'node:fs';
import path from 'node:path';
import { errnoOf, writeFileAtomic } from '../server/files';
import {
  type AnswersDoc,
  asSurveyJson,
  estimateMinutes,
  fail,
  formatIssue,
  inspectSurvey,
  invariant,
  isAnswerable,
  ok,
  parseAnswersFile,
  type Result,
  type Survey,
  type SurveyJson,
  usesMermaid,
} from '../shared';
import { type EmbeddedImage, embedImages, htmlBlockWarnings } from './images';

export interface LoadedFile {
  /** 読んだ JSON（定義かどうかは、これから検査する） */
  readonly raw: unknown;
  /** 絶対パス */
  readonly file: string;
  /** 画像の相対パスの基準 */
  readonly dir: string;
}

const reason = (e: unknown): string =>
  errnoOf(e) === 'ENOENT' ? 'ファイルがありません' : String(e instanceof Error ? e.message : e);

/** 指定された入力のファイルを、テキストで読む。読めなければ、失敗（`label` は、文面に出す名前） */
export function readInputText(file: string, label: string = file): Result<string, string> {
  try {
    return ok(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fail(`${label} を読めません: ${reason(e)}`);
  }
}

/** 出力のファイルを、壊れない書き方（一時ファイル → rename）で書く。ディレクトリがなければ作る */
export function writeOutputFile(out: string, data: string): void {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  writeFileAtomic(out, data);
}

/** JSON のファイルを読む（BOM つきも読む）。読めない・JSON でないときは、失敗 */
export function readJsonText(file: string, label: string = file): Result<unknown, string> {
  const text = readInputText(file, label);
  if (!text.ok) return text;
  try {
    return ok(JSON.parse(text.value.replace(/^\uFEFF/, '')));
  } catch (e) {
    return fail(`${label} を JSON として読めません: ${(e as Error).message}`);
  }
}

export function loadSurveyFile(file: string, cwd: string): Result<LoadedFile, string> {
  const abs = path.resolve(cwd, file);
  const raw = readJsonText(abs, file);
  return raw.ok ? ok({ raw: raw.value, file: abs, dir: path.dirname(abs) }) : raw;
}

/** 回答ファイル（.md も .json も）を読む。読めなければ、失敗 */
export function loadAnswersFile(file: string, cwd: string): Result<AnswersDoc, string> {
  const text = readInputText(path.resolve(cwd, file), file);
  if (!text.ok) return text;
  const parsed = parseAnswersFile(text.value);
  return parsed.ok ? parsed : fail(...parsed.errors.map((e) => `${file}: ${e}`));
}

/** 検査だけの段（画像は触らない）。誤り・警告は、1 行の文字列（`path: 内容`） */
export type Checked =
  | { readonly ok: true; readonly survey: Survey; readonly raw: SurveyJson; readonly warnings: string[] }
  | { readonly ok: false; readonly errors: string[]; readonly warnings: string[] };

export function checkSurvey(input: unknown): Checked {
  const { result, warnings } = inspectSurvey(input);
  const lines = warnings.map(formatIssue);
  if (!result.ok) return { ok: false, errors: result.errors.map(formatIssue), warnings: lines };
  const raw = asSurveyJson(input);
  invariant(raw !== undefined, '検査を通った定義が、オブジェクトではありません');
  return { ok: true, survey: result.value, raw, warnings: lines };
}

export interface LoadedSurvey {
  readonly raw: SurveyJson;
  readonly survey: Survey;
  /** 定義のあるディレクトリ（画像の相対パスの基準） */
  readonly dir: string;
}

/** 定義を、読んで、検査する（画像は埋め込まない）。`label` は、エラー文の見出し（例: `--survey `） */
export function loadCheckedSurvey(file: string, cwd: string, label: string): Result<LoadedSurvey, string> {
  const loaded = loadSurveyFile(file, cwd);
  if (!loaded.ok) return loaded;
  const checked = checkSurvey(loaded.value.raw);
  if (!checked.ok) return fail(`${label}の定義にエラーがあります:`, ...checked.errors.map((e) => `  ${e}`));
  return ok({ raw: checked.raw, survey: checked.survey, dir: loaded.value.dir });
}

/** 検査と、画像の埋め込みを終えた結果。失敗でも、`questions`・`estimateMinutes` は、検査を通っていれば入る（`check` が出す） */
export type Prepared =
  | {
      readonly ok: true;
      readonly warnings: string[];
      readonly survey: Survey;
      /** 生の定義 */
      readonly raw: SurveyJson;
      /** 画像を data URI に埋め込んだ定義 */
      readonly embedded: SurveyJson;
      readonly images: readonly EmbeddedImage[];
      /** 答える質問の数（info を除く） */
      readonly questions: number;
      readonly estimateMinutes: number | null;
      readonly mermaid: boolean;
    }
  | {
      readonly ok: false;
      readonly errors: string[];
      readonly warnings: string[];
      readonly questions: number;
      readonly estimateMinutes: number | null;
    };

/** 定義を検査して、画像を埋め込む */
export function prepareSurvey(input: unknown, baseDir: string): Prepared {
  const checked = checkSurvey(input);
  if (!checked.ok) return { ...checked, questions: 0, estimateMinutes: null };
  const { survey, raw } = checked;
  const embedded = embedImages(raw, baseDir);
  const questions = survey.questions.filter(isAnswerable).length;
  const minutes = estimateMinutes(survey);
  const warnings = [...checked.warnings, ...embedded.warnings, ...htmlBlockWarnings(raw)];
  if (embedded.errors.length > 0)
    return { ok: false, errors: embedded.errors, warnings, questions, estimateMinutes: minutes };
  return {
    ok: true,
    warnings,
    survey,
    raw,
    embedded: embedded.value,
    images: embedded.images,
    questions,
    estimateMinutes: minutes,
    mermaid: usesMermaid(raw),
  };
}

// `export <survey.html | session-id> [-o <file>] [--force]`：アンケートの定義（JSON）を取り出す。
//   HTML      埋め込みの定義（#oshiete-survey）。顧客に渡す形なので、intent・purpose・audience・notes は、もともと入っていない
//   session   AI モードのセッション（.oshiete/<session>/survey.json）。intent を含む、管理者用の全体（AI が足した節も入る）
// どちらも、`oshiete check`・`build`・`host publish` に、そのまま渡せる。
import path from 'node:path';
import {
  describeError,
  extractEmbeddedSurvey,
  fail,
  isAnswerable,
  ok,
  parseSurveyId,
  type Result,
  type Survey,
  type SurveyJson,
} from '../../shared';
import type { Args } from '../args';
import { type CliContext, depsFor, failure, type Output, projectRoot } from '../context';
import { definitionText, exportPath, hasAiOnlyKeys, writeExportFile } from '../export-output';
import { checkSurvey, readInputText } from '../prepare';

const USAGE = 'oshiete export <survey.html | session-id> [-o <file>] [--force]';

interface Extracted {
  readonly raw: SurveyJson;
  readonly survey: Survey;
  readonly source: 'html' | 'session';
}

function fromHtml(file: string, cwd: string): Result<Extracted, string> {
  const text = readInputText(path.resolve(cwd, file), file);
  if (!text.ok) return text;
  const embedded = extractEmbeddedSurvey(text.value);
  if (!embedded.ok) return fail(...embedded.errors.map((e) => `${file}: ${e}`));
  const checked = checkSurvey(embedded.value);
  if (!checked.ok) return fail(`${file} の定義にエラーがあります:`, ...checked.errors.map((e) => `  ${e}`));
  return ok({ raw: checked.raw, survey: checked.survey, source: 'html' });
}

function fromSession(id: string, args: Args, ctx: CliContext): Result<Extracted, string> {
  const parsed = parseSurveyId(id);
  if (!parsed.ok) return fail(`セッション名が不正です: ${JSON.stringify(id)}`);
  const session = depsFor(projectRoot(args.flags, ctx.cwd), ctx).sessions.findById(parsed.value);
  if (session === undefined)
    return fail(
      ...describeError({ kind: 'not-found', session: parsed.value }),
      'HTML ファイルを渡すときは、拡張子つきで指定してください（例: hearing.html）',
    );
  return ok({ raw: session.raw, survey: session.survey, source: 'session' });
}

export function exportCommand(args: Args, ctx: CliContext): Output {
  const target = args.pos[0];
  if (!target) return failure([`HTML ファイルか、セッション名を指定してください（使い方: ${USAGE}）`]);
  // セッション名は、英小文字・数字・ハイフンだけ。それ以外（`.`・`/` を含む）は、ファイルの道
  const extracted = parseSurveyId(target).ok ? fromSession(target, args, ctx) : fromHtml(target, ctx.cwd);
  if (!extracted.ok) return failure(extracted.errors);
  const { raw, survey, source } = extracted.value;
  const includesIntent = hasAiOnlyKeys(raw);
  const out = exportPath(ctx.cwd, args.flags.out, `${survey.id}.survey.json`);
  const written = writeExportFile(out, definitionText(raw), args.flags.force);
  if (!written.ok) return failure(written.errors);
  return {
    ok: true,
    out,
    id: survey.id,
    source,
    includesIntent,
    questions: survey.questions.filter(isAnswerable).length,
    note:
      source === 'html'
        ? '単体 HTML に埋め込まれた、顧客向けの定義です（intent・purpose・audience・notes は、入っていません）'
        : includesIntent
          ? '管理者用の、全体の定義です（intent などを含みます）。顧客に渡すのは、oshiete build が作る HTML です'
          : '管理者用の定義です（このセッションには、intent などの AI 専用のキーがありません）',
  };
}

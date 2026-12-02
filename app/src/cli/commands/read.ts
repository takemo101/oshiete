// `read <answers.md|.json> [--survey survey.json] [--format md|json]`：AI が読みやすい要約（digest）を出す。
import { buildDigest, findProblems } from '../../shared';
import type { Args } from '../args';
import { type CliContext, failure, type Output } from '../context';
import { loadAnswersFile, loadCheckedSurvey } from '../prepare';

export function read(args: Args, ctx: CliContext): Output {
  const file = args.pos[0];
  if (!file) {
    return failure([
      '回答ファイル（.md または .json）を指定してください（使い方: oshiete read <answers.md|.json> [--survey survey.json]）',
    ]);
  }
  const format = args.flags.format ?? 'md';
  if (format !== 'md' && format !== 'json') return failure([`--format は md か json です（${format}）`]);
  const doc = loadAnswersFile(file, ctx.cwd);
  if (!doc.ok) return failure(doc.errors);
  const def = args.flags.survey ? loadCheckedSurvey(args.flags.survey, ctx.cwd, '--survey ') : undefined;
  if (def && !def.ok) return failure(def.errors);
  const survey = def?.ok ? def.value.survey : null;
  const raw = def?.ok ? def.value.raw : null;
  const problems = findProblems(doc.value, survey, raw);
  return {
    ok: true,
    file,
    survey: doc.value.survey,
    respondent: doc.value.respondent?.name ?? null,
    status: doc.value.status,
    progress: doc.value.progress,
    problems,
    digest: buildDigest({ doc: doc.value, survey, raw, problems }),
    ...(format === 'json' ? { doc: doc.value } : {}),
  };
}

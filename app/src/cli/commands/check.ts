// `check <survey.json>`：定義を検査する。
import type { Args } from '../args';
import { type CliContext, failure, type Output } from '../context';
import { loadSurveyFile, prepareSurvey } from '../prepare';

export function check(args: Args, ctx: CliContext): Output {
  const file = args.pos[0];
  if (!file) return failure(['survey.json を指定してください（使い方: oshiete check <survey.json>）']);
  const loaded = loadSurveyFile(file, ctx.cwd);
  if (!loaded.ok) return failure(loaded.errors);
  const r = prepareSurvey(loaded.value.raw, loaded.value.dir);
  return {
    ok: r.ok,
    errors: r.ok ? [] : r.errors,
    warnings: r.warnings,
    questions: r.questions,
    estimateMinutes: r.estimateMinutes,
    ...(r.ok ? { id: r.survey.id, mermaid: r.mermaid, images: r.images.length } : {}),
  };
}

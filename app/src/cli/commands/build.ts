// `build <survey.json> [-o out.html] [--prefill answers.md]`：単体 HTML を作る（オフライン）。
import path from 'node:path';
import { loadMermaidTag, loadTemplate, renderHtml } from '../../server/html';
import { hashSurvey, importAnswers } from '../../shared';
import type { Args } from '../args';
import { type CliContext, failure, type Output } from '../context';
import { loadAnswersFile, loadSurveyFile, prepareSurvey, writeOutputFile } from '../prepare';

export function build(args: Args, ctx: CliContext): Output {
  const file = args.pos[0];
  if (!file) return failure(['survey.json を指定してください（使い方: oshiete build <survey.json> [-o out.html]）']);
  const loaded = loadSurveyFile(file, ctx.cwd);
  if (!loaded.ok) return failure(loaded.errors);
  const { dir } = loaded.value;
  const prepared = prepareSurvey(loaded.value.raw, dir);
  if (!prepared.ok) return failure(prepared.errors, { warnings: prepared.warnings });
  const { survey, raw, embedded } = prepared;
  const hash = hashSurvey(raw);
  const warnings = [...prepared.warnings];
  let prefill: { answers: unknown; respondent: string; startedAt: string | null } | undefined;

  if (args.flags.prefill) {
    const doc = loadAnswersFile(args.flags.prefill, ctx.cwd);
    if (!doc.ok)
      return failure(
        doc.errors.map((e) => `--prefill: ${e}`),
        { warnings },
      );
    const imp = importAnswers(survey, doc.value, hash);
    if (imp.surveyMismatch) {
      return failure(
        [`--prefill: 別のアンケートの回答ファイルです（回答: ${doc.value.survey.id}、定義: ${survey.id}）`],
        { warnings },
      );
    }
    if (imp.hashMismatch)
      warnings.push(
        '--prefill: 回答を書き出したあとで、定義が変わっています。質問が変わっていると、回答が合わないことがあります',
      );
    if (imp.ignored.length)
      warnings.push(`--prefill: 定義にない質問、または型が違う質問の回答は、入れていません: ${imp.ignored.join('、')}`);
    prefill = { answers: imp.sheet.answers, respondent: imp.sheet.respondent, startedAt: imp.sheet.startedAt };
  }

  const html = renderHtml({
    template: loadTemplate(ctx.publicDir),
    survey: embedded,
    meta: { hash, built: ctx.clock.now(), ...(prefill ? { prefill } : {}) },
    live: null,
    ...(prepared.mermaid ? { mermaid: loadMermaidTag(ctx.publicDir) } : {}),
  });
  const out = path.resolve(ctx.cwd, args.flags.out ?? path.join(dir, `${survey.id}.html`));
  writeOutputFile(out, html);
  return {
    ok: true,
    out,
    bytes: Buffer.byteLength(html),
    questions: prepared.questions,
    estimateMinutes: prepared.estimateMinutes,
    mermaid: prepared.mermaid,
    images: prepared.images.length,
    hash,
    warnings,
  };
}

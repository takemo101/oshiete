// `followup <survey.json> <answers.md|.json> [-o out.json]`：未回答・わからない・答えたくない・途中の質問だけの、次回用の定義を作る。
import path from 'node:path';
import { estimateMinutes, followupDefinition, formatIssue, inspectSurvey } from '../../shared';
import type { Args } from '../args';
import { type CliContext, failure, type Output } from '../context';
import { isLocalRef, mapImageRefs } from '../images';
import { loadAnswersFile, loadCheckedSurvey, writeOutputFile } from '../prepare';

const posix = (p: string): string => p.split(path.sep).join('/');

export function followup(args: Args, ctx: CliContext): Output {
  const [surveyFile, answersFile] = args.pos;
  if (!surveyFile || !answersFile) {
    return failure([
      '定義と回答ファイルを指定してください（使い方: oshiete followup <survey.json> <answers.md|.json> [-o out.json]）',
    ]);
  }
  const def = loadCheckedSurvey(surveyFile, ctx.cwd, '');
  if (!def.ok) return failure(def.errors);
  const { raw, survey, dir } = def.value;
  const doc = loadAnswersFile(answersFile, ctx.cwd);
  if (!doc.ok) return failure(doc.errors);
  if (doc.value.survey.id !== survey.id) {
    return failure([`別のアンケートの回答ファイルです（回答: ${doc.value.survey.id}、定義: ${survey.id}）`]);
  }

  const next = followupDefinition(raw, survey, doc.value);
  if (next === null)
    return {
      ok: true,
      out: null,
      questions: 0,
      message: '聞き直す質問はありません（表示された質問に、すべて答えがありました）',
    };
  const { id, round, parent, ids, answered } = next;

  const out = path.resolve(ctx.cwd, args.flags.out ?? path.join(dir, `${id}.json`));
  const outDir = path.dirname(out);
  // 出力先が、元の定義と違うディレクトリなら、画像の相対パスを、出力先から見たものに直す
  const final =
    outDir === dir
      ? next.definition
      : mapImageRefs(next.definition, (ref) =>
          isLocalRef(ref) ? posix(path.relative(outDir, path.resolve(dir, ref.split(/[?#]/)[0] ?? ref))) : undefined,
        );
  const check = inspectSurvey(final);
  if (!check.result.ok)
    return failure(['聞き直しの定義を作れませんでした:', ...check.result.errors.map((e) => `  ${formatIssue(e)}`)]);
  writeOutputFile(out, `${JSON.stringify(final, null, 2)}\n`);
  return {
    ok: true,
    out,
    id,
    round,
    parent,
    questions: ids.length,
    ids,
    answered,
    estimateMinutes: estimateMinutes(check.result.value),
    warnings: check.warnings.map(formatIssue),
  };
}

// `collect <files|dir>... [--survey survey.json] [--csv out.csv]`：複数の回答を集計する。
import fs from 'node:fs';
import path from 'node:path';
import { encodeCsv, hashSurvey, parseAnswersFile } from '../../shared';
import type { Args } from '../args';
import { collect, type LoadedDoc } from '../collect';
import { type CliContext, failure, type Output } from '../context';
import { loadCheckedSurvey, readInputText, writeOutputFile } from '../prepare';

/** 引数（ファイル・ディレクトリ）を、読むファイルの一覧にする。ディレクトリは、直下の *.md / *.json */
function expandInputs(pos: readonly string[], cwd: string): { files: string[] } | { missing: string } {
  const files: string[] = [];
  const seen = new Set<string>();
  const add = (f: string): void => {
    const real = fs.realpathSync(f);
    if (!seen.has(real)) {
      seen.add(real);
      files.push(f);
    }
  };
  for (const p of pos) {
    const abs = path.resolve(cwd, p);
    let st: fs.Stats;
    try {
      st = fs.statSync(abs);
    } catch {
      return { missing: p };
    }
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(abs).sort()) {
        const f = path.join(abs, name);
        if (/\.(md|json)$/i.test(name) && fs.statSync(f).isFile()) add(f);
      }
    } else add(abs);
  }
  return { files };
}

export function collectCommand(args: Args, ctx: CliContext): Output {
  if (args.pos.length === 0) {
    return failure([
      '回答ファイル、またはディレクトリを指定してください（使い方: oshiete collect <files|dir>... [--survey survey.json] [--csv out.csv]）',
    ]);
  }
  const inputs = expandInputs(args.pos, ctx.cwd);
  if ('missing' in inputs) return failure([`${inputs.missing} がありません`]);
  const def = args.flags.survey ? loadCheckedSurvey(args.flags.survey, ctx.cwd, '--survey ') : undefined;
  if (def && !def.ok) return failure(def.errors);
  const survey = def?.ok ? def.value.survey : null;

  const skipped: { file: string; reason: string }[] = [];
  let docs: LoadedDoc[] = [];
  for (const file of inputs.files) {
    const text = readInputText(file);
    if (!text.ok) {
      skipped.push({ file, reason: text.errors.join('、') });
      continue;
    }
    const parsed = parseAnswersFile(text.value);
    if (parsed.ok) docs.push({ file, doc: parsed.value });
    else skipped.push({ file, reason: parsed.errors.join('、') });
  }
  // 同じアンケートの回答だけを集計する
  const surveyId = survey ? survey.id : docs[0]?.doc.survey.id;
  docs = docs.filter(({ file, doc }) => {
    if (doc.survey.id === surveyId) return true;
    skipped.push({ file, reason: `別のアンケート（${doc.survey.id}）の回答です（集計の対象: ${surveyId}）` });
    return false;
  });
  if (docs.length === 0) return failure(['集計できる回答ファイルがありません'], { skipped });

  const result = collect(docs, survey);
  const warnings = [...result.warnings];
  if (def?.ok) {
    const hash = hashSurvey(def.value.raw);
    const stale = docs.filter(({ doc }) => doc.survey.hash && doc.survey.hash !== hash).length;
    if (stale)
      warnings.push(
        `${stale} 件の回答は、いまの定義と、ハッシュが違います（定義が変わったあとに答えた、または変わる前に答えた回答が混ざっています）`,
      );
  }
  const output: Record<string, unknown> = {
    ok: true,
    survey: { id: surveyId, title: survey ? survey.title : docs[0]?.doc.survey.title },
    respondents: result.respondents,
    questions: result.questions,
    skipped,
    warnings,
  };
  if (args.flags.csv) {
    const csvPath = path.resolve(ctx.cwd, args.flags.csv);
    writeOutputFile(csvPath, encodeCsv(result.table));
    output.csv = csvPath;
  }
  return output;
}

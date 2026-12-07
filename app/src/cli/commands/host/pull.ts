// `host pull <id> [--out <dir>] [--csv <file>]`：回答を `<out>/<rid>.md`（回答ファイル）で書き出す（`oshiete collect <out>` に、そのまま渡せる）。
import path from 'node:path';
import { oshieteDir } from '../../../server/files';
import { inspectSurvey, toAnswersFile } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, sessionArg } from '../../context';
import { writeOutputFile } from '../../prepare';
import { describeFailures } from './api-failure';
import type { ResponsesBody } from './client';
import { connect } from './connect';

/** 回答を、回答者ごとに `<out>/<rid>.md`（回答ファイル）で書く。書いたファイル名を返す */
export function writeAnswerFiles(out: string, body: ResponsesBody): string[] {
  // 定義が読めれば、読みやすい Markdown に、定義の情報を使う（読めなくても、回答ファイルは書ける）
  const checked = inspectSurvey(body.survey).result;
  const survey = checked.ok ? checked.value : undefined;
  const files: string[] = [];
  for (const r of body.responses) {
    const name = `${r.rid}.md`;
    // 招待のアンケートは、記名：先頭に、招待者の名前（回答ファイルの構造化データは、そのまま。collect で読める）
    const named = r.name === undefined ? '' : `名前: ${r.name}\n\n`;
    writeOutputFile(path.join(out, name), `${named}${toAnswersFile(survey, r.doc)}`);
    files.push(name);
  }
  return files;
}

export async function pull(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], 'host pull <id> [--out <dir>] [--csv <file>]');
  if (!id.ok) return failure(id.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const { client, root } = conn.value;
  const got = await client.responses(id.value);
  if (!got.ok) return failure(describeFailures(got.errors));

  // 回答の個人情報を、うっかりコミットしない場所を、既定にする（.oshiete/ は、中身をコミットさせない）
  const out = args.flags.out
    ? path.resolve(ctx.cwd, args.flags.out)
    : path.join(oshieteDir(root), 'host-answers', id.value);
  const files = writeAnswerFiles(out, got.value);
  let csvFile: string | undefined;
  if (args.flags.csv) {
    const csv = await client.tableCsv(id.value);
    if (!csv.ok) return failure(describeFailures(csv.errors), { out, files });
    csvFile = path.resolve(ctx.cwd, args.flags.csv);
    writeOutputFile(csvFile, csv.value);
  }
  const submitted = got.value.responses.filter((r) => r.status === 'submitted').length;
  return {
    ok: true,
    id: id.value,
    out,
    count: files.length,
    submitted,
    partial: files.length - submitted,
    files,
    ...(csvFile === undefined ? {} : { csv: csvFile }),
  };
}

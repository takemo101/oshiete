// `host export <id> [--html] [-o <file>] [--force]`：ホストに公開した定義を、手元に書き出す。
//   既定        保存された管理者の定義（intent を含む JSON）。`oshiete check`・`build`・`host publish` に、そのまま渡せる
//   --html      単体 HTML（`oshiete build` と同じ。顧客に、そのまま渡せる。intent は、含まない）
import { extractEmbeddedSurvey, isAnswerable } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, sessionArg } from '../../context';
import { exportPath, hasAiOnlyKeys, writeExportFile } from '../../export-output';
import { checkSurvey } from '../../prepare';
import { describeFailures } from './api-failure';
import { connect } from './connect';

const USAGE = 'host export <id> [--html] [-o <file>] [--force]';
const BAD_REPLY = 'サーバーの返事を読めません。oshiete のバージョンが、ホストと合っているか確かめてください';

export async function hostExport(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], USAGE);
  if (!id.ok) return failure(id.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const { client } = conn.value;
  const html = args.flags.html;
  const got = html ? await client.htmlText(id.value) : await client.definitionText(id.value);
  if (!got.ok) return failure(describeFailures(got.errors));

  // 返事を、境界で 1 度だけ読む：定義として読めるものだけを書く
  let questions: number;
  let includesIntent: boolean;
  const text = got.value;
  if (html) {
    const embedded = extractEmbeddedSurvey(text);
    if (!embedded.ok) return failure([BAD_REPLY, ...embedded.errors]);
    const checked = checkSurvey(embedded.value);
    if (!checked.ok) return failure([BAD_REPLY, ...checked.errors]);
    questions = checked.survey.questions.filter(isAnswerable).length;
    includesIntent = false;
  } else {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return failure([BAD_REPLY, '定義が、JSON ではありません']);
    }
    const checked = checkSurvey(raw);
    if (!checked.ok) return failure([BAD_REPLY, ...checked.errors]);
    questions = checked.survey.questions.filter(isAnswerable).length;
    includesIntent = hasAiOnlyKeys(checked.raw);
  }

  const out = exportPath(ctx.cwd, args.flags.out, `${id.value}${html ? '.html' : '.survey.json'}`);
  const written = writeExportFile(out, text, args.flags.force);
  if (!written.ok) return failure(written.errors);
  return {
    ok: true,
    id: id.value,
    out,
    kind: html ? 'html' : 'definition',
    includesIntent,
    questions,
    bytes: Buffer.byteLength(text),
  };
}

// 招待者の名前の検査・並べ替え：入力（`--name`・`--names-file`）を、サーバーに送る前に、そろえる。サーバーも、同じ規則で検査する（二重の防ぎ）。
import path from 'node:path';
import { fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';
import type { CliContext } from '../../context';
import { readInputText } from '../../prepare';

export const NAME_MAX = 60;
/** 1 回に作れる人数（サーバーの上限） */
export const BATCH_MAX = 200;
const CONTROL = /\p{Cc}/u;

/** 1 つの名前の検査（前後の空白を除いたあと）。使えなければ、理由 */
export function nameProblem(name: string): string | undefined {
  const length = [...name].length;
  if (length === 0) return '空の名前は、使えません';
  if (length > NAME_MAX) return `名前は、${NAME_MAX} 文字までです（${JSON.stringify(name)}）`;
  if (CONTROL.test(name)) return `名前に、制御文字（タブ・改行など）は、使えません（${JSON.stringify(name)}）`;
  return undefined;
}

/** 単独の名前（`--to`・参照）をそろえる */
export function oneName(raw: string, flag: string): Result<string, string> {
  const name = raw.trim();
  const problem = nameProblem(name);
  return problem ? fail(`${flag}: ${problem}`) : ok(name);
}

/** `invite add` の名前：`--name`（何度でも）と、`--names-file`（1 行に 1 人。空行は、飛ばす）。重複・不正は、失敗 */
export function collectNames(args: Args, ctx: CliContext): Result<readonly string[], string> {
  const given = [...args.flags.names];
  if (args.flags.namesFile) {
    const file = readInputText(path.resolve(ctx.cwd, args.flags.namesFile), '--names-file');
    if (!file.ok) return file;
    // ファイルの空行は、飛ばす（`--name ""` は、不正として断る）
    given.push(
      ...file.value
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((l) => l.trim() !== ''),
    );
  }
  const names: string[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const raw of given) {
    const name = raw.trim();
    const problem = nameProblem(name);
    if (problem) errors.push(problem);
    else if (seen.has(name)) errors.push(`名前が、重複しています: ${JSON.stringify(name)}`);
    else {
      seen.add(name);
      names.push(name);
    }
  }
  if (errors.length > 0) return fail(...errors);
  if (names.length === 0)
    return fail('招待する名前を、--name <名前>（何度でも）か、--names-file <file>（1 行に 1 人）で指定してください');
  if (names.length > BATCH_MAX)
    return fail(`1 回に作れるのは、${BATCH_MAX} 人までです（${names.length} 人）。分けて実行してください`);
  return ok(names);
}

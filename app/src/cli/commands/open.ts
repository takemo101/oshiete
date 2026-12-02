// `open <survey.json|session> [--no-open] [--reset] [--root dir]`：AI モードを始める（セッションを作り、サーバーを起こして、URL を出す）。
import fs from 'node:fs';
import path from 'node:path';
import { sessionUrl } from '../../server/serverctl';
import { describeError, openSession, type Session } from '../../shared';
import type { Args } from '../args';
import { type CliContext, depsFor, failure, type Output, projectRoot, sessionArg } from '../context';
import { loadSurveyFile, prepareSurvey } from '../prepare';

const looksLikeSurveyFile = (target: string, cwd: string): boolean => {
  if (/\.json$/i.test(target)) return true;
  try {
    return fs.statSync(path.resolve(cwd, target)).isFile();
  } catch {
    return false;
  }
};

export async function open(args: Args, ctx: CliContext): Promise<Output> {
  const target = args.pos[0];
  if (!target) {
    return failure([
      'survey.json かセッション名を指定してください（使い方: oshiete open <survey.json|session> [--no-open] [--root dir]）',
    ]);
  }
  const root = projectRoot(args.flags, ctx.cwd);
  const deps = depsFor(root, ctx);
  const warnings: string[] = [];
  let session: Session;
  let resumed: boolean;

  if (looksLikeSurveyFile(target, ctx.cwd)) {
    const loaded = loadSurveyFile(target, ctx.cwd);
    if (!loaded.ok) return failure(loaded.errors);
    const prepared = prepareSurvey(loaded.value.raw, loaded.value.dir);
    if (!prepared.ok) return failure(prepared.errors, { warnings: prepared.warnings });
    warnings.push(...prepared.warnings);
    const opened = await openSession(deps, {
      raw: prepared.embedded,
      source: prepared.raw,
      baseDir: loaded.value.dir,
      reset: args.flags.reset,
    });
    if (!opened.ok) return failure(opened.errors.flatMap(describeError));
    session = opened.value.session;
    resumed = opened.value.resumed;
    if (resumed && opened.value.definitionDiffers) {
      warnings.push(
        `セッション "${session.id}" は、すでにあります。続きとして開き、定義は、差し替えていません（差し替えるときは、--reset を付けます。回答も消えます）`,
      );
    }
  } else {
    const id = sessionArg(target, 'open <survey.json|session>');
    if (!id.ok) return failure(id.errors);
    const found = deps.sessions.findById(id.value);
    if (found === undefined)
      return failure([`セッション "${id.value}" がありません。survey.json を指定して作ってください`]);
    session = found;
    resumed = true;
  }
  if (session.closed) {
    warnings.push(
      'このセッションは、終了しています（画面には、終了の表示が出ます）。聞き直すときは、--reset で作り直してください',
    );
  }

  const info = await ctx.server.ensure(root);
  const url = sessionUrl(info, session.id);
  const opened = !args.flags.noOpen && (await ctx.opener.open(url));
  if (!args.flags.noOpen && !opened) warnings.push('ブラウザを開けませんでした。url を手で開いてください');
  return {
    ok: true,
    session: session.id,
    url,
    dir: deps.sessions.filesOf(session.id).dir,
    opened,
    resumed,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

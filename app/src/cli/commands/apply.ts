// `apply <session>`：標準入力の JSON `{round?, append?, addOptions?, declineMore?, message?, close?}` を、検査して反映する。
// 検査してから書く（誤りが 1 つでもあれば、何も書かない）。成功したら、サーバーが動いていれば、画面へ SSE で知らせる。
import fs from 'node:fs';
import { applyReply, describeError, formatIssue, parseApplyInput, type Reply } from '../../shared';
import type { Args } from '../args';
import { type CliContext, depsFor, failure, type Output, projectRoot, sessionArg } from '../context';
import { embedImages } from '../images';

/**
 * 足す節・案の、ローカルの画像（相対パスは、open した survey.json のあるディレクトリが基準）を、data URI にする。
 * 埋め込み前の形も `original` に残す（セッションが、埋め込み前の定義に足して、ハッシュを求め直すため）。
 */
function embedReplyImages(reply: Reply, baseDir: string): { reply: Reply; errors: string[]; warnings: string[] } {
  const embedded = embedImages({ append: reply.append ?? [], addOptions: reply.addOptions ?? [] }, baseDir);
  // embedImages は、同じ形の複製を返す。足していないキーは、そのまま
  return {
    reply: {
      ...reply,
      ...(reply.append ? { append: embedded.value.append } : {}),
      ...(reply.addOptions ? { addOptions: embedded.value.addOptions } : {}),
      ...(reply.append || reply.addOptions
        ? {
            original: {
              ...(reply.append ? { append: reply.append } : {}),
              ...(reply.addOptions ? { addOptions: reply.addOptions } : {}),
            },
          }
        : {}),
    },
    errors: embedded.errors,
    warnings: embedded.warnings,
  };
}

export async function apply(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], 'apply <session>');
  if (!id.ok) return failure(id.errors);
  const root = projectRoot(args.flags, ctx.cwd);
  const deps = depsFor(root, ctx);
  const session = deps.sessions.findById(id.value);
  if (session === undefined) return failure(describeError({ kind: 'not-found', session: id.value }));

  // 読み込みの失敗（端末が入力でない・読めない）と、JSON の不正は、別の原因：どちらも、同じ文言で伝える
  let input: string;
  try {
    input = await ctx.stdin();
  } catch (e) {
    return failure([`標準入力の JSON を読めません: ${e instanceof Error ? e.message : String(e)}`]);
  }
  let json: unknown;
  try {
    json = JSON.parse(input);
  } catch (e) {
    return failure([`標準入力の JSON を読めません: ${e instanceof Error ? e.message : String(e)}`]);
  }
  const parsed = parseApplyInput(json);
  if (!parsed.ok) return failure(describeError({ kind: 'invalid-input', issues: parsed.errors }));

  const baseDir = session.baseDir && fs.existsSync(session.baseDir) ? session.baseDir : ctx.cwd;
  const embedded = embedReplyImages(parsed.value, baseDir);
  if (embedded.errors.length > 0) return failure(embedded.errors, { warnings: embedded.warnings });

  const applied = await applyReply(deps, id.value, embedded.reply);
  if (!applied.ok)
    return failure(
      applied.errors.flatMap(describeError),
      embedded.warnings.length ? { warnings: embedded.warnings } : {},
    );
  const { outcome, notified } = applied.value;
  const warnings = [...embedded.warnings, ...outcome.warnings.map(formatIssue)];

  const what = outcome.closed
    ? 'セッションを終了しました。'
    : outcome.addedOptions
      ? '画面に、新しい案を出しました。'
      : outcome.declined !== null
        ? '画面に、案を作れなかったことを伝えました。'
        : outcome.appended
          ? '画面に、新しい質問を出しました。'
          : '画面に、メッセージを出しました（セッションは続きます。相手は、ほかの質問に答え続けたり、送り直したりできます）。';
  const poll = outcome.closed
    ? ''
    : `次の送信を待つには、oshiete poll ${id.value} を実行してください（poll を使わない環境では、相手が「送りました」と伝えてから oshiete pull ${id.value}。watch を動かしているなら、そのままです）。`;
  const offline = notified
    ? ''
    : '（サーバーが動いていないので、画面へは知らせていません。oshiete open でサーバーを起こしてください）';
  return {
    ok: true,
    session: id.value,
    round: outcome.round,
    appended: outcome.appended ? { ...outcome.appended, questions: outcome.appended.ids.length } : null,
    ...(outcome.addedOptions ? { addedOptions: outcome.addedOptions } : {}),
    ...(outcome.declined !== null ? { declined: outcome.declined } : {}),
    ...(outcome.message ? { message: { id: outcome.message.id, round: outcome.message.round } } : {}),
    closed: outcome.closed,
    notified,
    ...(warnings.length > 0 ? { warnings } : {}),
    nextStep: `${what}${poll}${offline}`,
  };
}

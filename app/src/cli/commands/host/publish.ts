// `host publish <survey.json> --share distribute|collaborate [--password … | --no-password] [--deadline <ISO>] [--force]`
// 定義を検査し（`check` と同じ）、画像を埋め込んで、管理者 API へ送る。回答用の URL と、作ったパスワード（1 回だけ）を出す。
import type { Args } from '../../args';
import { type CliContext, failure, type Output } from '../../context';
import { loadSurveyFile, prepareSurvey } from '../../prepare';
import type { PublishBody } from './client';
import { connect } from './connect';
import { parseDeadline } from './deadline';

const SHARES = ['distribute', 'collaborate'] as const;

export async function publish(args: Args, ctx: CliContext): Promise<Output> {
  const { flags } = args;
  const file = args.pos[0];
  if (!file)
    return failure(['survey.json を指定してください（使い方: oshiete host publish <survey.json> --share distribute）']);
  const errors: string[] = [];
  const share = SHARES.find((s) => s === flags.share);
  if (!share) errors.push('--share に、distribute（配布）か collaborate（共同回答）を指定してください');
  if (flags.password !== undefined && flags.noPassword) errors.push('--password と --no-password は、同時に使えません');
  if (flags.password === '') errors.push('--password が、空です');
  const deadline = flags.deadline === undefined ? undefined : parseDeadline(flags.deadline);
  if (deadline && !deadline.ok) errors.push(...deadline.errors);
  if (errors.length > 0 || !share) return failure(errors);

  const loaded = loadSurveyFile(file, ctx.cwd);
  if (!loaded.ok) return failure(loaded.errors);
  const prepared = prepareSurvey(loaded.value.raw, loaded.value.dir);
  if (!prepared.ok) return failure(prepared.errors, { warnings: prepared.warnings });

  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors, { warnings: prepared.warnings });

  const body: PublishBody = {
    survey: prepared.embedded,
    share,
    ...(flags.password === undefined ? {} : { password: flags.password }),
    ...(flags.noPassword ? { noPassword: true } : {}),
    ...(deadline?.ok ? { deadline: deadline.value } : {}),
  };
  const id = prepared.survey.id;
  const sent = await conn.value.client.publish(id, body, flags.force);
  const warnings = [...prepared.warnings];
  if (share === 'collaborate')
    warnings.push(
      '共同回答（collaborate）は、まだ回答者が使えません。公開はできますが、回答の画面には、案内だけが出ます',
    );
  if (!sent.ok) return failure(sent.errors, { warnings });
  const r = sent.value;
  return {
    ok: true,
    id,
    share,
    created: r.created,
    url: r.url,
    hash: r.hash,
    ...(r.password === undefined
      ? {}
      : { password: r.password, passwordNote: 'このパスワードは、今回だけ表示します。回答者に伝えてください' }),
    noPassword: flags.noPassword,
    questions: prepared.questions,
    images: prepared.images.length,
    warnings,
  };
}

// `host publish <survey.json> --share distribute|collaborate [--access password|invite] [--password … | --no-password] [--deadline <ISO>] [--force]`
// 定義を検査し（`check` と同じ）、画像を埋め込んで、管理者 API へ送る。回答用の URL と、作ったパスワード（1 回だけ）を出す。
import type { Args } from '../../args';
import { type CliContext, failure, type Output } from '../../context';
import { loadSurveyFile, prepareSurvey } from '../../prepare';
import { describeFailures } from './api-failure';
import type { PublishBody } from './client';
import { connect } from './connect';
import { parseDeadline } from './deadline';
import { shownOnce } from './password-field';

const SHARES = ['distribute', 'collaborate'] as const;
const ACCESSES = ['password', 'invite'] as const;

export async function publish(args: Args, ctx: CliContext): Promise<Output> {
  const { flags } = args;
  const file = args.pos[0];
  if (!file)
    return failure(['survey.json を指定してください（使い方: oshiete host publish <survey.json> --share distribute）']);
  const errors: string[] = [];
  const share = SHARES.find((s) => s === flags.share);
  if (!share) errors.push('--share に、distribute（配布）か collaborate（共同回答）を指定してください');
  const access = flags.access === undefined ? undefined : ACCESSES.find((a) => a === flags.access);
  if (flags.access !== undefined && !access)
    errors.push(
      '--access に、password（パスワードで入る。既定）か invite（招待した人だけが、専用の URL で入る）を指定してください',
    );
  if (access === 'invite') {
    if (flags.password !== undefined || flags.noPassword)
      errors.push('--access invite では、パスワードは使いません（--password・--no-password は、付けられません）');
    if (share === 'collaborate')
      errors.push('招待（--access invite）は、配布（--share distribute）とだけ組み合わせられます');
  }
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
    ...(access === undefined ? {} : { access }),
    ...(flags.password === undefined ? {} : { password: flags.password }),
    ...(flags.noPassword ? { noPassword: true } : {}),
    ...(deadline?.ok ? { deadline: deadline.value } : {}),
  };
  const id = prepared.survey.id;
  const sent = await conn.value.client.publish(id, body, flags.force);
  const warnings = [...prepared.warnings];
  if (!sent.ok) return failure(describeFailures(sent.errors), { warnings });
  const r = sent.value;
  if (access === 'invite' || r.access === 'invite')
    return {
      ok: true,
      id,
      share,
      access: 'invite',
      created: r.created,
      hash: r.hash,
      questions: prepared.questions,
      images: prepared.images.length,
      warnings,
      next: [
        `招待者を追加する: oshiete host invite add ${id} --name <名前> --out urls.txt（URL は、画面に出さず、このファイルにだけ書きます）`,
      ],
    };
  return {
    ok: true,
    id,
    share,
    access: 'password',
    created: r.created,
    url: r.url,
    hash: r.hash,
    ...shownOnce(r.password),
    noPassword: flags.noPassword,
    questions: prepared.questions,
    images: prepared.images.length,
    warnings,
  };
}

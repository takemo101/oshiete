// `host close|hide|open|password <id>`：公開の状態（公開中／参照のみ／閲覧禁止）と、パスワードを変える。
import type { Args } from '../../args';
import { type CliContext, failure, type Output, sessionArg } from '../../context';
import { describeFailures } from './api-failure';
import { connect } from './connect';
import { parseDeadline } from './deadline';
import { shownOnce } from './password-field';
import type { StatusChange } from './schemas';

const LABEL: Record<StatusChange['effectiveStatus'], string> = {
  open: '公開中',
  closed: '参照のみ',
  hidden: '閲覧禁止',
};

/** 公開に戻したのに、期限が過ぎている（`open` のまま `effectiveStatus` が `closed`）：回答者は、まだ書けない */
const EXPIRED_NOTE =
  '期限が過ぎているので、回答者は、まだ参照のみです。host open <id> --deadline <ISO>（または none）で、期限を直してください';

const changed = (id: string, r: StatusChange): Output => ({
  ok: true,
  id,
  status: r.status,
  effectiveStatus: r.effectiveStatus,
  state: LABEL[r.effectiveStatus],
  deadline: r.deadline,
  ...(r.status === 'open' && r.effectiveStatus !== 'open' ? { note: EXPIRED_NOTE } : {}),
});

/** `close <id> [--message …]`：参照のみ（公開停止）にする。回答者は、アンケートと自分の回答を読めるだけ */
export async function close(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], 'host close <id> [--message …]');
  if (!id.ok) return failure(id.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const r = await conn.value.client.close(id.value, args.flags.message);
  return r.ok ? changed(id.value, r.value) : failure(describeFailures(r.errors));
}

/** `hide <id>`：閲覧禁止（回答者は入れない。回答は残る） */
export async function hide(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], 'host hide <id>');
  if (!id.ok) return failure(id.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const r = await conn.value.client.hide(id.value);
  return r.ok ? changed(id.value, r.value) : failure(describeFailures(r.errors));
}

/** `open <id> [--deadline <ISO>|none]`：公開に戻す。`none` で、期限をなくす */
export async function open(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], 'host open <id> [--deadline <ISO>|none]');
  if (!id.ok) return failure(id.errors);
  const given = args.flags.deadline;
  const deadline = given === undefined || given === 'none' ? undefined : parseDeadline(given);
  if (deadline && !deadline.ok) return failure(deadline.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const r = await conn.value.client.open(id.value, given === 'none' ? null : deadline?.value);
  return r.ok ? changed(id.value, r.value) : failure(describeFailures(r.errors));
}

/** `password <id> [--password … | --no-password]`：パスワードを変える（どちらも省くと、ランダムに作って、1 回だけ出す） */
export async function password(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], 'host password <id> [--password … | --no-password]');
  if (!id.ok) return failure(id.errors);
  const { password: given, noPassword } = args.flags;
  if (given !== undefined && noPassword) return failure(['--password と --no-password は、同時に使えません']);
  if (given === '') return failure(['--password が、空です']);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const r = await conn.value.client.setPassword(id.value, {
    ...(given === undefined ? {} : { password: given }),
    ...(noPassword ? { noPassword: true } : {}),
  });
  if (!r.ok) return failure(describeFailures(r.errors));
  return {
    ok: true,
    id: id.value,
    noPassword,
    ...shownOnce(r.value.password),
    note: '以前のパスワードで入った回答者は、入り直しが必要です',
  };
}

// `oshiete host invite <add|list|reissue|revoke|remove|expire|rename>`：招待モード（access: invite）の、招待者の管理。
// **URL は、画面（標準出力・標準エラー・エラー文）に、出さない**。`--out <file>`（権限 600）にだけ書く。出力の JSON に、URL・token を含めない。
import path from 'node:path';
import { fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, sessionArg } from '../../context';
import type { HttpHostClient } from './client';
import { connect } from './connect';
import { parseDeadline } from './deadline';
import { collectNames, oneName } from './invite-names';
import type { Invite, IssuedInvite } from './schemas';
import { checkSecretOut, writeSecretFile } from './secret-file';
import { INVITE_SUBS, type InviteSub, isInviteSub } from './subs';

/** `名前<TAB>URL` を 1 行ずつ（名前に、タブ・改行は、入らない） */
const urlLines = (issued: readonly IssuedInvite[]): string =>
  `${issued.map((i) => `${i.name}\t${i.url}`).join('\n')}\n`;

/** `--out` を決める（なければ、失敗：URL を、画面に出さないので、出力先が、必須）。作る前に、書けることを確かめる */
function outFile(args: Args, ctx: CliContext, usage: string): Result<string, string> {
  if (!args.flags.out)
    return fail(
      `--out <file> が必要です（使い方: oshiete ${usage}）。招待の URL は、画面に出さず、このファイル（権限 600）にだけ書きます`,
    );
  const out = path.resolve(ctx.cwd, args.flags.out);
  const checked = checkSecretOut(out, args.flags.force);
  return checked.ok ? ok(out) : checked;
}

/** 名前（一意）か `inv_…` の id で、招待者を引く。見つからない・複数は、失敗 */
async function resolveInvite(
  client: HttpHostClient,
  id: string,
  ref: string | undefined,
): Promise<Result<Invite, string>> {
  if (ref === undefined || ref.trim() === '')
    return fail('招待者を、名前か id（inv_…）で指定してください（host invite list <id> で、一覧を見られます）');
  const list = await client.listInvites(id);
  if (!list.ok) return list;
  const wanted = ref.trim();
  const byId = list.value.filter((i) => i.id === wanted);
  const hits = byId.length > 0 ? byId : list.value.filter((i) => i.name === wanted);
  if (hits.length === 1 && hits[0]) return ok(hits[0]);
  return fail(
    hits.length === 0
      ? `招待者が見つかりません: ${JSON.stringify(wanted)}（host invite list ${id} で、名前を確かめてください）`
      : `同じ名前の招待者が、複数います: ${JSON.stringify(wanted)}。id（inv_…）で指定してください`,
  );
}

/** 出力の、招待者の指し方（平らに：`inviteId`・`name`） */
const who = (i: Invite): { inviteId: string; name: string } => ({ inviteId: i.id, name: i.name });

/** URL の書き出しに失敗したときの、案内（URL は、失われている） */
const lostUrl = (id: string, names: readonly string[], reason: readonly string[]): ReturnType<typeof failure> =>
  failure(
    [
      ...reason,
      '招待者は、作られていますが、URL を書けなかったので、失われました。host invite reissue <id> <名前> --out <file> で、URL を再発行してください（古い URL は、無効になります）',
    ],
    { id, names },
  );

async function add(args: Args, ctx: CliContext): Promise<Output> {
  const usage = 'host invite add <id> (--name <名前> … | --names-file <file>) [--expires <ISO>] --out <file> [--force]';
  const id = sessionArg(args.pos[0], usage);
  if (!id.ok) return failure(id.errors);
  const errors: string[] = [];
  const names = collectNames(args, ctx);
  if (!names.ok) errors.push(...names.errors);
  const expires = args.flags.expires === undefined ? undefined : parseDeadline(args.flags.expires, '--expires');
  if (expires && !expires.ok) errors.push(...expires.errors);
  const out = outFile(args, ctx, usage);
  if (!out.ok) errors.push(...out.errors);
  if (errors.length > 0 || !names.ok || !out.ok) return failure(errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);

  const made = await conn.value.client.addInvites(id.value, names.value, expires?.ok ? expires.value : undefined);
  if (!made.ok) return failure(made.errors);
  const written = writeSecretFile(out.value, urlLines(made.value));
  if (!written.ok) return lostUrl(id.value, names.value, written.errors);
  return {
    ok: true,
    id: id.value,
    count: made.value.length,
    out: out.value,
    names: made.value.map((i) => i.name),
    ...(expires?.ok ? { expiresAt: expires.value } : {}),
    note: 'URL は、--out のファイルにだけ書きました（権限 600）。安全な場所で扱い、本人にだけ渡してください',
  };
}

async function list(args: Args, ctx: CliContext): Promise<Output> {
  const id = sessionArg(args.pos[0], 'host invite list <id>');
  if (!id.ok) return failure(id.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const got = await conn.value.client.listInvites(id.value);
  if (!got.ok) return failure(got.errors);
  const counts: Record<string, number> = {};
  for (const i of got.value) counts[i.status] = (counts[i.status] ?? 0) + 1;
  return { ok: true, id: id.value, total: got.value.length, counts, invites: got.value };
}

async function reissue(args: Args, ctx: CliContext): Promise<Output> {
  const usage = 'host invite reissue <id> <名前|inv_…> --out <file> [--force]';
  const id = sessionArg(args.pos[0], usage);
  if (!id.ok) return failure(id.errors);
  const out = outFile(args, ctx, usage); // 再発行すると、古い URL が、すぐ無効になる：書けることを、先に確かめる
  if (!out.ok) return failure(out.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const { client } = conn.value;
  const target = await resolveInvite(client, id.value, args.pos[1]);
  if (!target.ok) return failure(target.errors);
  const issued = await client.reissueInvite(id.value, target.value.id);
  if (!issued.ok) return failure(issued.errors);
  const written = writeSecretFile(out.value, urlLines([issued.value]));
  if (!written.ok) return lostUrl(id.value, [target.value.name], written.errors);
  return {
    ok: true,
    id: id.value,
    ...who(target.value),
    out: out.value,
    note: '古い URL は、無効になりました。新しい URL は、--out のファイルにだけ書きました（権限 600）',
  };
}

/** 引いてから、変える：`revoke`・`remove`・`expire`・`rename` の共通の流れ */
async function change(
  args: Args,
  ctx: CliContext,
  usage: string,
  action: string,
  run: (client: HttpHostClient, id: string, target: Invite) => Promise<Result<unknown, string>>,
  extra: Readonly<Record<string, unknown>> = {},
): Promise<Output> {
  const id = sessionArg(args.pos[0], usage);
  if (!id.ok) return failure(id.errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const { client } = conn.value;
  const target = await resolveInvite(client, id.value, args.pos[1]);
  if (!target.ok) return failure(target.errors);
  const done = await run(client, id.value, target.value);
  if (!done.ok) return failure(done.errors);
  return { ok: true, id: id.value, action, ...who(target.value), ...extra };
}

const revoke = (args: Args, ctx: CliContext): Promise<Output> =>
  change(args, ctx, 'host invite revoke <id> <名前|inv_…>', 'revoke', (c, id, t) => c.revokeInvite(id, t.id), {
    note: 'URL を無効にしました。回答は、残っています',
  });

const remove = (args: Args, ctx: CliContext): Promise<Output> =>
  change(args, ctx, 'host invite remove <id> <名前|inv_…>', 'remove', (c, id, t) => c.removeInvite(id, t.id), {
    note: '招待者と、その人の回答を、消しました',
  });

async function expire(args: Args, ctx: CliContext): Promise<Output> {
  const usage = 'host invite expire <id> <名前|inv_…> (--at <ISO> | --clear)';
  const { at, clear } = args.flags;
  if (at !== undefined && clear) return failure(['--at と --clear は、同時に使えません']);
  if (at === undefined && !clear)
    return failure([
      `期限を --at <ISO> で決めるか、--clear（アンケートの期限に従う）を付けてください（使い方: oshiete ${usage}）`,
    ]);
  const when = at === undefined ? undefined : parseDeadline(at, '--at');
  if (when && !when.ok) return failure(when.errors);
  const expiresAt = when?.ok ? when.value : null;
  return change(
    args,
    ctx,
    usage,
    'expire',
    (c, id, t) => c.updateInvite(id, t.id, { expiresAt }),
    expiresAt === null ? { followsSurveyDeadline: true } : { expiresAt },
  );
}

async function rename(args: Args, ctx: CliContext): Promise<Output> {
  const usage = 'host invite rename <id> <名前|inv_…> --to <新しい名前>';
  if (args.flags.to === undefined) return failure([`--to <新しい名前> が必要です（使い方: oshiete ${usage}）`]);
  const name = oneName(args.flags.to, '--to');
  if (!name.ok) return failure(name.errors);
  return change(args, ctx, usage, 'rename', (c, id, t) => c.updateInvite(id, t.id, { name: name.value }), {
    newName: name.value,
  });
}

type Handler = (args: Args, ctx: CliContext) => Promise<Output>;

/** サブコマンドの対応表（`INVITE_SUBS` と型で揃う） */
const HANDLERS: Record<InviteSub, Handler> = { add, list, reissue, revoke, remove, expire, rename };

export async function invite(args: Args, ctx: CliContext): Promise<Output> {
  const sub = args.pos[0];
  if (!isInviteSub(sub))
    return failure([
      sub === undefined ? 'サブコマンドを指定してください' : `未知のサブコマンドです: ${sub}`,
      `使えるもの: ${INVITE_SUBS.join('・')}（oshiete host invite --help で、使い方を確かめてください）`,
    ]);
  return HANDLERS[sub]({ pos: args.pos.slice(1), flags: args.flags }, ctx);
}

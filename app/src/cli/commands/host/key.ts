// `oshiete host key <add|list|delete>`：MCP（`/mcp`）の API キーの管理。
// **秘密（`osk_…`）は、画面（標準出力・標準エラー・エラー文）に、出さない**。add は、`--out <file>`（権限 600）にだけ書く（1 行：キーだけ）。
// 出力の JSON に、秘密を含めない。`destroy` のバックアップには、含めない（鍵は、移さない）。
import path from 'node:path';
import { fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, failure, type Output } from '../../context';
import { connect } from './connect';
import { parseDeadline } from './deadline';
import { nameProblem } from './invite-names';
import { checkSecretOut, writeSecretFile } from './secret-file';
import { isKeySub, KEY_SUBS, type KeySub } from './subs';

const SCOPES = ['full', 'read'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_MAX = 3650;
const ADD_USAGE =
  'host key add --name <名前> [--scope full|read] [--expires <ISO> | --days <n>] --out <file> [--force]';

/** 期限：`--expires`（ISO）か `--days`（今から n 日）。どちらもなければ、無期限（undefined）。過去は、失敗 */
function expiresOf(args: Args, ctx: CliContext): Result<string | undefined, string> {
  const { expires, days } = args.flags;
  if (expires !== undefined && days !== undefined) return fail('--expires と --days は、同時に使えません');
  const now = Date.parse(ctx.clock.now());
  if (expires !== undefined) {
    const at = parseDeadline(expires, '--expires');
    if (!at.ok) return at;
    return Date.parse(at.value) > now ? ok(at.value) : fail('--expires は、未来の時刻にしてください');
  }
  if (days === undefined) return ok(undefined);
  const n = Number(days);
  if (!/^\d+$/.test(days) || n < 1 || n > DAYS_MAX)
    return fail(`--days は、1〜${DAYS_MAX} の整数で指定してください: ${JSON.stringify(days)}`);
  return ok(new Date(now + n * DAY_MS).toISOString());
}

async function add(args: Args, ctx: CliContext): Promise<Output> {
  const errors: string[] = [];
  const name = (args.flags.name ?? '').trim();
  if (args.flags.names.length > 1) errors.push('--name は、1 つだけ指定してください');
  else if (args.flags.name === undefined)
    errors.push(`--name <名前>（用途のメモ）が必要です（使い方: oshiete ${ADD_USAGE}）`);
  else {
    const problem = nameProblem(name);
    if (problem) errors.push(`--name: ${problem}`);
  }
  const scope = args.flags.scope === undefined ? 'full' : SCOPES.find((s) => s === args.flags.scope);
  if (!scope) errors.push('--scope に、full（全部できる。既定）か read（読み取りだけ）を指定してください');
  const expiresAt = expiresOf(args, ctx);
  if (!expiresAt.ok) errors.push(...expiresAt.errors);
  let out = '';
  if (!args.flags.out)
    errors.push(
      `--out <file> が必要です（使い方: oshiete ${ADD_USAGE}）。キーの秘密は、画面に出さず、このファイル（権限 600）にだけ書きます`,
    );
  else {
    out = path.resolve(ctx.cwd, args.flags.out);
    const checked = checkSecretOut(out, args.flags.force);
    if (!checked.ok) errors.push(...checked.errors);
  }
  if (errors.length > 0 || !scope || !expiresAt.ok) return failure(errors);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);

  const made = await conn.value.client.createKey({
    name,
    scope,
    ...(expiresAt.value === undefined ? {} : { expiresAt: expiresAt.value }),
  });
  if (!made.ok) return failure(made.errors);
  const { key, secret } = made.value;
  const written = writeSecretFile(out, `${secret}\n`);
  if (!written.ok)
    return failure(
      [
        ...written.errors,
        `キーは作られましたが、秘密を書けなかったので失われました。host key delete ${key.id} で消して、作り直してください`,
      ],
      { id: key.id },
    );
  return {
    ok: true,
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    scope: key.scope,
    ...(key.expiresAt === null ? { unlimited: true } : { expiresAt: key.expiresAt }),
    out,
    note: 'キーの秘密は、--out のファイルにだけ書きました（権限 600）。MCP のクライアントに、Authorization: Bearer <キー> で渡します。二度と表示できません',
  };
}

async function list(args: Args, ctx: CliContext): Promise<Output> {
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const got = await conn.value.client.listKeys();
  if (!got.ok) return failure(got.errors);
  return { ok: true, total: got.value.length, keys: got.value };
}

/** 削除：`key_…` の id か、名前（複数に一致したら、失敗）で指す */
async function remove(args: Args, ctx: CliContext): Promise<Output> {
  const ref = args.pos[0]?.trim();
  if (!ref)
    return failure(['キーを、名前か id（key_…）で指定してください（使い方: oshiete host key delete <id|名前>）']);
  const conn = connect(args, ctx);
  if (!conn.ok) return failure(conn.errors);
  const { client } = conn.value;
  const got = await client.listKeys();
  if (!got.ok) return failure(got.errors);
  const byId = got.value.filter((k) => k.id === ref);
  const hits = byId.length > 0 ? byId : got.value.filter((k) => k.name === ref);
  const target = hits[0];
  if (hits.length !== 1 || !target)
    return failure([
      hits.length === 0
        ? `API キーが見つかりません: ${JSON.stringify(ref)}（host key list で確かめてください）`
        : `同じ名前のキーが、複数あります: ${JSON.stringify(ref)}。id（key_…）で指定してください`,
    ]);
  const done = await client.deleteKey(target.id);
  if (!done.ok) return failure(done.errors);
  return {
    ok: true,
    id: target.id,
    name: target.name,
    prefix: target.prefix,
    note: 'キーを消しました。このキーで、MCP には、すぐ入れなくなります',
  };
}

type Handler = (args: Args, ctx: CliContext) => Promise<Output>;

/** サブコマンドの対応表（`KEY_SUBS` と型で揃う） */
const HANDLERS: Record<KeySub, Handler> = { add, list, delete: remove };

export async function key(args: Args, ctx: CliContext): Promise<Output> {
  const sub = args.pos[0];
  if (!isKeySub(sub))
    return failure([
      sub === undefined ? 'サブコマンドを指定してください' : `未知のサブコマンドです: ${sub}`,
      `使えるもの: ${KEY_SUBS.join('・')}（oshiete host key --help で、使い方を確かめてください）`,
    ]);
  return HANDLERS[sub]({ pos: args.pos.slice(1), flags: args.flags }, ctx);
}

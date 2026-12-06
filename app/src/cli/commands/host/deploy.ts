// `host deploy [--dir …] [--admins-file <path>] [--dry-run]`：`npx --yes wrangler` で、D1 → スキーマ → シークレット → デプロイ。
// wrangler は、引数の配列で起こす（シェルの文字列にしない）。シークレットの値は、標準入力で渡し、引数・出力・ログに出さない。
import fs from 'node:fs';
import path from 'node:path';
import { assertNever, fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, projectRoot } from '../../context';
import { readInputText, writeOutputFile } from '../../prepare';
import { type Admins, parseAdmins } from './admins';
import { readHostConfig, updateHostConfig } from './config';
import type { ProcessOutcome } from './env';
import { DEFAULT_DIR } from './init';
import { ensureRoomSetup, readWranglerConfig, setDatabaseId } from './wrangler-config';

const WRANGLER = ['--yes', 'wrangler'] as const;
const ADMINS_SECRET = 'OSHIETE_ADMINS';
const SESSION_SECRET = 'OSHIETE_SESSION_SECRET';
const HIDDEN = '（値は標準入力で渡します。伏せています）';
const UUID = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;
const DATABASE_ID_LINE = /database_id["']?\s*[:=]\s*["']([0-9a-fA-F-]{36})["']/;
const WORKERS_URL = /https:\/\/[A-Za-z0-9._-]+\.workers\.dev/;
const TAIL_LINES = 12;

/** 実行する wrangler のコマンド 1 つ（`stdin` は、実際に流す値。表示するときは、伏せる） */
interface Step {
  readonly kind: 'd1-create' | 'd1-schema' | 'secret-admins' | 'secret-session' | 'deploy';
  readonly label: string;
  readonly args: readonly string[];
  readonly stdin?: string;
}

const show = (s: Step): string =>
  `npx ${[...WRANGLER, ...s.args].join(' ')}${s.stdin === undefined ? '' : `  ${HIDDEN}`}`;

/** 出力から、伏せたい文字を除いて、最後の数行だけにする */
function tail(out: ProcessOutcome, secrets: readonly string[]): string {
  let text = `${out.stdout}\n${out.stderr}`;
  for (const s of secrets) if (s.length >= 4) text = text.replaceAll(s, '***');
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .slice(-TAIL_LINES)
    .join('\n');
}

/** シークレットの元：`--admins-file`、なければ環境変数 `OSHIETE_ADMINS`。どちらもなければ undefined */
function adminsSource(args: Args, ctx: CliContext): Result<Admins | undefined, string> {
  const file = args.flags.adminsFile;
  let raw: string | undefined;
  if (file) {
    const read = readInputText(path.resolve(ctx.cwd, file), '--admins-file');
    if (!read.ok) return read;
    raw = read.value;
  } else raw = ctx.host.env(ADMINS_SECRET);
  if (raw === undefined || (!file && raw.trim() === '')) return ok(undefined);
  const admins = parseAdmins(raw);
  return admins.ok ? admins : fail(...admins.errors.map((e) => `${file ? '--admins-file' : ADMINS_SECRET}: ${e}`));
}

export async function deploy(args: Args, ctx: CliContext): Promise<Output> {
  const root = projectRoot(args.flags, ctx.cwd);
  const dirName = args.flags.dir ?? DEFAULT_DIR;
  const dir = path.resolve(root, dirName);
  const configFile = path.join(dir, 'wrangler.jsonc');
  if (!fs.existsSync(configFile))
    return failure([`${dirName}/wrangler.jsonc がありません。先に oshiete host init を実行してください`]);
  const configText = readInputText(configFile, `${dirName}/wrangler.jsonc`);
  if (!configText.ok) return failure(configText.errors);
  // 共同回答の部屋（ROOM）の設定が、古い wrangler.jsonc に無ければ足す（無いと、Worker が、すべての要求に 503 を返す）
  const room = ensureRoomSetup(configText.value, `${dirName}/wrangler.jsonc`);
  if (!room.ok) return failure(room.errors);
  const notes: string[] = [];
  const warnings: string[] = [];
  if (room.value.added.length > 0) {
    notes.push(
      `wrangler.jsonc に、共同回答の部屋（Durable Object ROOM）の設定を${args.flags.dryRun ? '足す予定です' : '足しました'}: ${room.value.added.join('、')}`,
    );
    if (room.value.commentsLost) warnings.push('wrangler.jsonc を組み直したので、コメントが消えました');
    if (!args.flags.dryRun) writeOutputFile(configFile, room.value.text);
  }
  const wrangler = readWranglerConfig(room.value.text, `${dirName}/wrangler.jsonc`);
  if (!wrangler.ok) return failure(wrangler.errors);
  const host = readHostConfig(root);
  if (!host.ok) return failure(host.errors);
  const admins = adminsSource(args, ctx);
  if (!admins.ok) return failure(admins.errors);
  if (admins.value === undefined && !host.value.adminsSet)
    return failure([
      '管理者の一覧がありません。--admins-file <path>（1 行に 1 人：ユーザー名:パスワード）か、環境変数 OSHIETE_ADMINS で渡してください',
    ]);

  const info = wrangler.value;
  const needCreate = info.databaseId === '';
  const sessionSecret = host.value.sessionSecretSet ? undefined : ctx.host.randomHex(32);
  const steps: Step[] = [
    ...(needCreate
      ? [{ kind: 'd1-create' as const, label: 'D1 を作る', args: ['d1', 'create', info.databaseName] }]
      : []),
    {
      kind: 'd1-schema',
      label: 'スキーマを適用する',
      args: ['d1', 'execute', info.databaseName, '--remote', '--file', 'schema.sql'],
    },
    ...(admins.value
      ? [
          {
            kind: 'secret-admins' as const,
            label: '管理者を設定する',
            args: ['secret', 'put', ADMINS_SECRET],
            stdin: admins.value.text,
          },
        ]
      : []),
    ...(sessionSecret === undefined
      ? []
      : [
          {
            kind: 'secret-session' as const,
            label: 'セッションの秘密を設定する',
            args: ['secret', 'put', SESSION_SECRET],
            stdin: sessionSecret,
          },
        ]),
    { kind: 'deploy', label: 'デプロイする', args: ['deploy'] },
  ];

  if (args.flags.dryRun)
    return {
      ok: true,
      dryRun: true,
      cwd: dir,
      commands: steps.map(show),
      warnings,
      notes: [
        ...notes,
        ...(admins.value ? [] : [`${ADMINS_SECRET} は、設定済みなので、変えません`]),
        ...(sessionSecret === undefined ? [`${SESSION_SECRET} は、設定済みなので、変えません`] : []),
      ],
    };

  const secrets = [...(admins.value?.secrets ?? []), ...(sessionSecret ? [sessionSecret] : [])];
  const done: string[] = [];
  let databaseId = info.databaseId;
  let deployOutput = '';
  for (const step of steps) {
    const out = await ctx.host.runner.run({
      command: 'npx',
      args: [...WRANGLER, ...step.args],
      cwd: dir,
      stdin: step.stdin,
    });
    if (out.code !== 0)
      return failure([`wrangler の「${step.label}」に失敗しました（終了コード ${out.code}）`, tail(out, secrets)], {
        done,
      });
    done.push(step.label);
    const recorded = record(step, out, {
      root,
      configFile,
      databaseName: info.databaseName,
      firstUser: admins.value?.firstUser,
    });
    if (!recorded.ok) return failure(recorded.errors, { done });
    databaseId = recorded.value.databaseId ?? databaseId;
    if (step.kind === 'deploy') deployOutput = `${out.stdout}\n${out.stderr}`;
  }

  const found = WORKERS_URL.exec(deployOutput)?.[0];
  if (found) {
    const saved = updateHostConfig(root, { url: found });
    if (!saved.ok) return failure(saved.errors, { done });
  } else
    warnings.push(
      'デプロイの出力から、URL を読み取れませんでした。Cloudflare の画面で URL を確かめ、--url <URL> で指定してください（.oshiete/host.json の url にも書けます）',
    );
  return { ok: true, dir, url: found, databaseId, done, notes, warnings };
}

interface RecordContext {
  readonly root: string;
  readonly configFile: string;
  readonly databaseName: string;
  readonly firstUser: string | undefined;
}

/** 成功した 1 手のあとの記録：D1 の id を wrangler.jsonc へ、設定済みの目印を host.json へ（途中で止まっても、続きから動かせる） */
function record(step: Step, out: ProcessOutcome, c: RecordContext): Result<{ readonly databaseId?: string }, string> {
  switch (step.kind) {
    case 'd1-create': {
      const text = `${out.stdout}\n${out.stderr}`;
      const id = DATABASE_ID_LINE.exec(text)?.[1] ?? UUID.exec(text)?.[0];
      if (!id)
        return fail(
          `D1 は作られましたが、出力から database_id を読み取れませんでした。npx wrangler d1 info ${c.databaseName} で id を調べ、wrangler.jsonc の "database_id" に書いてから、もう一度実行してください`,
        );
      const next = setDatabaseId(fs.readFileSync(c.configFile, 'utf8'), id);
      if (!next.ok) return next;
      writeOutputFile(c.configFile, next.value);
      return ok({ databaseId: id });
    }
    case 'secret-admins': {
      // 最初の管理者を、既定のユーザーにする（名前は、秘密ではない）
      const current = readHostConfig(c.root);
      if (!current.ok) return current;
      const user = current.value.user ? undefined : c.firstUser;
      const saved = updateHostConfig(c.root, { adminsSet: true, ...(user ? { user } : {}) });
      return saved.ok ? ok({}) : saved;
    }
    case 'secret-session': {
      const saved = updateHostConfig(c.root, { sessionSecretSet: true });
      return saved.ok ? ok({}) : saved;
    }
    case 'd1-schema':
    case 'deploy':
      return ok({});
    default:
      return assertNever(step.kind);
  }
}

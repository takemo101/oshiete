// `host deploy [--dir …] [--auth basic|access] [--access-team <名前>] [--access-aud <値>] [--admins-file <path>] [--dry-run]`：`npx --yes wrangler` で、D1 → スキーマ → シークレット → デプロイ。
// wrangler は、引数の配列で起こす（シェルの文字列にしない）。シークレットの値は、標準入力で渡し、引数・出力・ログに出さない。
import fs from 'node:fs';
import path from 'node:path';
import { assertNever, fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, projectRoot } from '../../context';
import { readInputText, writeOutputFile } from '../../prepare';
import { accessGuide, hostOf } from './access-guide';
import { type Admins, parseAdmins } from './admins';
import { type AuthMode, parseAccessAud, parseAccessTeam, parseAuthMode } from './auth';
import { type HostConfig, readHostConfig, updateHostConfig } from './config';
import type { ProcessOutcome } from './env';
import { DEFAULT_DIR } from './init';
import { ensureRoomSetup, readWranglerConfig, setDatabaseId } from './wrangler-config';
import { ensureVars, readVars } from './wrangler-vars';

const WRANGLER = ['--yes', 'wrangler'] as const;
const ADMINS_SECRET = 'OSHIETE_ADMINS';
const SESSION_SECRET = 'OSHIETE_SESSION_SECRET';
const VAR_AUTH = 'OSHIETE_AUTH';
const VAR_TEAM = 'OSHIETE_ACCESS_TEAM';
const VAR_AUD = 'OSHIETE_ACCESS_AUD';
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
function adminsSource(args: Args, ctx: CliContext, auth: AuthMode): Result<Admins | undefined, string> {
  const file = args.flags.adminsFile;
  let raw: string | undefined;
  if (file) {
    const read = readInputText(path.resolve(ctx.cwd, file), '--admins-file');
    if (!read.ok) return read;
    raw = read.value;
  } else raw = ctx.host.env(ADMINS_SECRET);
  if (raw === undefined || (!file && raw.trim() === '')) return ok(undefined);
  const admins = parseAdmins(raw, auth);
  return admins.ok ? admins : fail(...admins.errors.map((e) => `${file ? '--admins-file' : ADMINS_SECRET}: ${e}`));
}

/** 認証の方式と、`wrangler.jsonc` の `vars` に書くもの（秘密でないものだけ） */
interface AuthPlan {
  readonly mode: AuthMode;
  /** 書きたい変数。basic で、書く必要がなければ、空 */
  readonly vars: Readonly<Record<string, string>>;
  /** access で、AUD が、まだ無い（Access のアプリケーションを作るまで、管理者の経路は 503） */
  readonly missingAud: boolean;
}

/**
 * 方式：`--auth`、なければ host.json の auth、なければ `wrangler.jsonc` の変数、なければ basic。
 * チーム名・AUD：フラグ、なければ `wrangler.jsonc` に、すでにある値（2 回目の deploy では、省ける）。
 * basic で `OSHIETE_AUTH` を書くのは、`--auth basic` を指定したときと、`access` から戻すときだけ（変数がなければ、basic と同じ）。
 */
function planAuth(args: Args, host: HostConfig, current: Readonly<Record<string, string>>): Result<AuthPlan, string> {
  const { auth, accessTeam, accessAud } = args.flags;
  const errors: string[] = [];
  let mode: AuthMode = host.auth ?? (current[VAR_AUTH] === 'access' ? 'access' : 'basic');
  if (auth !== undefined) {
    const given = parseAuthMode(auth);
    if (given.ok) mode = given.value;
    else errors.push(...given.errors);
  }
  if (errors.length > 0) return fail(...errors);
  if (mode === 'basic') {
    if (accessTeam !== undefined || accessAud !== undefined)
      return fail('--access-team・--access-aud は、--auth access のときだけ使えます');
    const write = auth !== undefined || (current[VAR_AUTH] !== undefined && current[VAR_AUTH] !== 'basic');
    const vars: Record<string, string> = write ? { [VAR_AUTH]: 'basic' } : {};
    return ok({ mode, vars, missingAud: false });
  }
  const teamText = accessTeam ?? current[VAR_TEAM];
  if (teamText === undefined || teamText === '')
    errors.push('--auth access には、--access-team <チーム名>（Zero Trust のチーム名。例: myteam）が必要です');
  const team = teamText ? parseAccessTeam(teamText) : undefined;
  if (team && !team.ok) errors.push(...team.errors);
  const audText = accessAud ?? current[VAR_AUD];
  const aud = audText ? parseAccessAud(audText) : undefined;
  if (aud && !aud.ok) errors.push(...aud.errors);
  if (errors.length > 0 || !team?.ok) return fail(...errors);
  return ok({
    mode,
    vars: { [VAR_AUTH]: 'access', [VAR_TEAM]: team.value, ...(aud?.ok ? { [VAR_AUD]: aud.value } : {}) },
    missingAud: !aud?.ok,
  });
}

const authLabel: Record<AuthMode, string> = { basic: 'Basic 認証', access: 'Cloudflare Access' };

const adminsForm = (mode: AuthMode): string =>
  mode === 'access' ? 'メールアドレス、または token:<クライアント ID>' : 'ユーザー名:パスワード';

export async function deploy(args: Args, ctx: CliContext): Promise<Output> {
  const root = projectRoot(args.flags, ctx.cwd);
  const dirName = args.flags.dir ?? DEFAULT_DIR;
  const dir = path.resolve(root, dirName);
  const configFile = path.join(dir, 'wrangler.jsonc');
  const configName = `${dirName}/wrangler.jsonc`;
  if (!fs.existsSync(configFile))
    return failure([`${dirName}/wrangler.jsonc がありません。先に oshiete host init を実行してください`]);
  const configText = readInputText(configFile, configName);
  if (!configText.ok) return failure(configText.errors);
  const host = readHostConfig(root);
  if (!host.ok) return failure(host.errors);

  // 何かを書く前に、入力を、すべて検査する（認証の方式・チーム名・AUD・管理者の一覧）
  const current = readVars(configText.value, configName);
  if (!current.ok) return failure(current.errors);
  const plan = planAuth(args, host.value, current.value);
  if (!plan.ok) return failure(plan.errors);
  const mode = plan.value.mode;
  const admins = adminsSource(args, ctx, mode);
  if (!admins.ok) return failure(admins.errors);
  // 方式を切り替えると、管理者の一覧の形が変わる：設定済みの一覧は、使えない
  const switched = (host.value.auth ?? 'basic') !== mode;
  if (admins.value === undefined && (!host.value.adminsSet || switched))
    return failure([
      switched && host.value.adminsSet
        ? `認証の方式を ${authLabel[mode]} に切り替えるので、管理者の一覧を、${adminsForm(mode)} の形で渡し直してください（--admins-file <path>、または環境変数 OSHIETE_ADMINS）`
        : `管理者の一覧がありません。--admins-file <path>（1 行に 1 ${mode === 'access' ? 'つ' : '人'}：${adminsForm(mode)}）か、環境変数 OSHIETE_ADMINS で渡してください`,
    ]);

  // 共同回答の部屋（ROOM）の設定が、古い wrangler.jsonc に無ければ足す（無いと、Worker が、すべての要求に 503 を返す）
  const room = ensureRoomSetup(configText.value, configName);
  if (!room.ok) return failure(room.errors);
  const varsSetup = ensureVars(room.value.text, configName, plan.value.vars);
  if (!varsSetup.ok) return failure(varsSetup.errors);
  const notes: string[] = [];
  const warnings: string[] = [];
  const dry = args.flags.dryRun;
  if (room.value.added.length > 0)
    notes.push(
      `wrangler.jsonc に、共同回答の部屋（Durable Object ROOM）の設定を${dry ? '足す予定です' : '足しました'}: ${room.value.added.join('、')}`,
    );
  if (varsSetup.value.changed.length > 0)
    notes.push(
      `wrangler.jsonc の vars に、${dry ? '次を書く予定です' : '次を書きました'}（秘密ではありません）: ${varsSetup.value.changed.map((k) => `${k}=${JSON.stringify(plan.value.vars[k])}`).join('、')}`,
    );
  if (room.value.commentsLost || varsSetup.value.commentsLost)
    warnings.push('wrangler.jsonc を組み直したので、コメントが消えました');
  if (plan.value.missingAud)
    warnings.push(
      'AUD（--access-aud）が、まだありません。Access のアプリケーションを作って、AUD を渡し、もう一度デプロイするまで、管理者の経路は 503 です',
    );
  if (!dry && varsSetup.value.text !== configText.value) writeOutputFile(configFile, varsSetup.value.text);
  const wrangler = readWranglerConfig(varsSetup.value.text, configName);
  if (!wrangler.ok) return failure(wrangler.errors);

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

  // host.json の auth：access のとき・指定したとき・すでにあるときだけ書く（basic の既定のままなら、書かない）
  const authPatch: HostConfig =
    mode === 'access' || args.flags.auth !== undefined || host.value.auth !== undefined ? { auth: mode } : {};
  const guide = mode === 'access' ? accessGuide(hostOf(host.value.url)) : [];

  if (dry)
    return {
      ok: true,
      dryRun: true,
      cwd: dir,
      auth: mode,
      commands: steps.map(show),
      warnings,
      ...(guide.length > 0 ? { next: guide } : {}),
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
      authPatch,
    });
    if (!recorded.ok) return failure(recorded.errors, { done });
    databaseId = recorded.value.databaseId ?? databaseId;
    if (step.kind === 'deploy') deployOutput = `${out.stdout}\n${out.stderr}`;
  }

  const found = WORKERS_URL.exec(deployOutput)?.[0];
  const saved = updateHostConfig(root, { ...(found ? { url: found } : {}), ...authPatch });
  if (!saved.ok) return failure(saved.errors, { done });
  if (!found)
    warnings.push(
      'デプロイの出力から、URL を読み取れませんでした。Cloudflare の画面で URL を確かめ、--url <URL> で指定してください（.oshiete/host.json の url にも書けます）',
    );
  return {
    ok: true,
    dir,
    url: found,
    auth: mode,
    databaseId,
    done,
    notes,
    warnings,
    ...(mode === 'access' ? { next: accessGuide(hostOf(found ?? saved.value.url)) } : {}),
  };
}

interface RecordContext {
  readonly root: string;
  readonly configFile: string;
  readonly databaseName: string;
  readonly firstUser: string | undefined;
  /** `host.json` に書く認証の方式（書かないときは、空） */
  readonly authPatch: HostConfig;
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
      const saved = updateHostConfig(c.root, { adminsSet: true, ...c.authPatch, ...(user ? { user } : {}) });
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

// `host destroy [--dir oshiete-host] (--backup <dir> | --no-backup) --confirm <Worker 名> [--keep-data] [--dry-run]`
// デプロイしたホスト（Worker と D1）を消す。**取り返しがつかない**ので、次を満たさないと、何も実行しない：
//   - `--confirm` が、`wrangler.jsonc` の `name` と、一致する（`--dry-run` は、なくてよい）
//   - `--backup <dir>`（全アンケートを書き出してから消す。1 つでも失敗したら、消さない）か、`--no-backup`
// 手元のファイル（`oshiete-host/`・管理者の一覧・バックアップ）は、消さない。
import path from 'node:path';
import { encodeCsv, parseSurveyId } from '../../../shared';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, projectRoot } from '../../context';
import { readInputText, writeOutputFile } from '../../prepare';
import { describeFailures } from './api-failure';
import { readHostConfig, updateHostConfig } from './config';
import { connect } from './connect';
import type { ProcessOutcome } from './env';
import { DEFAULT_DIR } from './init';
import { writeAnswerFiles } from './pull';
import type { Invite } from './schemas';
import { readDestroyTargets } from './wrangler-config';
import { tail, WRANGLER } from './wrangler-output';

/**
 * 「すでに無い」の見分け（再実行で、続きから消せるように）。wrangler の**エラー文に頼っている**（終了コードでは、区別できない）：
 *   Worker：「This Worker does not exist on your account」（コード 10007）／D1：「Couldn't find DB with name …」（コード 7404）／ほか not found 系。
 * 文言は、wrangler の版で変わりうるので、これに当たったときは、出力の warnings に、そう書く。当たらなければ、失敗として止める。
 */
const ALREADY_GONE = /does not exist|not found|couldn'?t find|could not find|no such|\b10007\b|\b7404\b/i;

interface Step {
  readonly label: string;
  readonly args: readonly string[];
}

const show = (s: Step): string => `npx ${[...WRANGLER, ...s.args].join(' ')}`;

interface BackupSummary {
  readonly dir: string;
  readonly surveys: readonly { readonly id: string; readonly respondents: number }[];
}

const invitesCsv = (invites: readonly Invite[]): string =>
  encodeCsv([
    ['id', '名前', '状態', '期限', '最初の開封', '最後の開封', '開封回数', '提出'],
    ...invites.map((i) => [
      i.id,
      i.name,
      i.status,
      i.expiresAt ?? '',
      i.firstOpenedAt ?? '',
      i.lastOpenedAt ?? '',
      String(i.openCount),
      i.submittedAt ?? '',
    ]),
  ]);

/** 全アンケートを `<dir>/<id>/` に書き出す（`<rid>.md`・`definition.survey.json`・`table.csv`）。1 つでも失敗したら、失敗 */
async function backupAll(
  args: Args,
  ctx: CliContext,
  dir: string,
): Promise<{ ok: true; backup: BackupSummary } | { ok: false; errors: readonly string[] }> {
  const conn = connect(args, ctx);
  if (!conn.ok) return { ok: false, errors: conn.errors };
  const { client } = conn.value;
  const list = await client.listSurveys();
  if (!list.ok) return { ok: false, errors: describeFailures(list.errors) };
  const surveys: { id: string; respondents: number }[] = [];
  for (const s of list.value) {
    const id = parseSurveyId(s.id);
    if (!id.ok) return { ok: false, errors: [`ホストのアンケートの id が、不正です: ${JSON.stringify(s.id)}`] };
    const responses = await client.responses(id.value);
    if (!responses.ok) return { ok: false, errors: describeFailures(responses.errors) };
    const definition = await client.definitionText(id.value);
    if (!definition.ok) return { ok: false, errors: describeFailures(definition.errors) };
    const csv = await client.tableCsv(id.value);
    if (!csv.ok) return { ok: false, errors: describeFailures(csv.errors) };
    const out = path.join(dir, id.value);
    writeAnswerFiles(out, responses.value);
    writeOutputFile(path.join(out, 'definition.survey.json'), definition.value);
    writeOutputFile(path.join(out, 'table.csv'), csv.value);
    if (s.access === 'invite') {
      // 招待の一覧（名前・状態・開封・提出・期限）。URL・token は、サーバーが、返さない（一覧に、含まれない）
      const invites = await client.listInvites(id.value);
      if (!invites.ok) return { ok: false, errors: describeFailures(invites.errors) };
      writeOutputFile(path.join(out, 'invites.csv'), invitesCsv(invites.value));
    }
    surveys.push({ id: id.value, respondents: responses.value.responses.length });
  }
  return { ok: true, backup: { dir, surveys } };
}

export async function destroy(args: Args, ctx: CliContext): Promise<Output> {
  const { flags } = args;
  const root = projectRoot(flags, ctx.cwd);
  const dirName = flags.dir ?? DEFAULT_DIR;
  const dir = path.resolve(root, dirName);
  const configName = `${dirName}/wrangler.jsonc`;
  const text = readInputText(path.join(dir, 'wrangler.jsonc'), configName);
  if (!text.ok)
    return failure([
      ...text.errors,
      '消す対象の Worker の名前を、wrangler.jsonc から読みます（--dir で場所を指定できます）',
    ]);
  const target = readDestroyTargets(text.value, configName);
  if (!target.ok) return failure(target.errors);
  const { name, databaseName } = target.value;
  const dry = flags.dryRun;

  // 取り返しがつかない操作の、入口の確認（すべて、通信・実行の前）
  const errors: string[] = [];
  if (flags.backup !== undefined && flags.noBackup) errors.push('--backup と --no-backup は、同時に使えません');
  else if ((flags.backup === undefined || flags.backup === '') && !flags.noBackup)
    errors.push(
      'バックアップの指定が必要です。消す前に、全アンケートを書き出すなら --backup <dir>（例: --backup backup/）、書き出さずに消すなら --no-backup を付けてください',
    );
  if (!dry) {
    if (flags.confirm === undefined)
      errors.push(
        `消す対象は、Worker「${name}」${flags.keepData ? '' : `と D1「${databaseName}」`}です。間違いなければ、--confirm ${name} を付けてください`,
      );
    else if (flags.confirm !== name)
      errors.push(
        `--confirm が、wrangler.jsonc の name と一致しません（指定: ${JSON.stringify(flags.confirm)}、name: ${JSON.stringify(name)}）。何も実行していません`,
      );
  }
  if (errors.length > 0) return failure(errors, { worker: name, d1: flags.keepData ? null : databaseName });

  const steps: Step[] = [
    { label: `Worker「${name}」を消す`, args: ['delete', name, '--force'] },
    ...(flags.keepData ? [] : [{ label: `D1「${databaseName}」を消す`, args: ['d1', 'delete', databaseName, '-y'] }]),
  ];
  const backupDir = flags.backup === undefined ? undefined : path.resolve(ctx.cwd, flags.backup);
  const base = { worker: name, d1: flags.keepData ? null : databaseName };
  const warnings: string[] = [];

  if (dry)
    return {
      ok: true,
      dryRun: true,
      ...base,
      cwd: dir,
      backup: backupDir === undefined ? null : { dir: backupDir, surveys: [] },
      commands: steps.map(show),
      done: [],
      remaining: steps.map((s) => s.label),
      warnings: [
        ...(backupDir === undefined
          ? ['--no-backup なので、回答は、バックアップされずに消えます']
          : [
              `--dry-run なので、バックアップは取っていません（実行では、全アンケートを ${backupDir}/<id>/ に書き出してから消します）`,
            ]),
      ],
      next: [],
    };

  // 消す前に、バックアップ（1 つでも失敗したら、何も消さない）
  let backup: BackupSummary | null = null;
  if (backupDir !== undefined) {
    const result = await backupAll(args, ctx, backupDir);
    if (!result.ok)
      return failure(
        [...result.errors, 'バックアップに失敗したので、何も消していません（回答も、Worker も、D1 も、そのままです）'],
        { ...base, backup: null, done: [], remaining: steps.map((s) => s.label) },
      );
    backup = result.backup;
  } else warnings.push('--no-backup を指定したので、バックアップは取っていません');

  const done: string[] = [];
  for (const [i, step] of steps.entries()) {
    const out: ProcessOutcome = await ctx.host.runner.run({
      command: 'npx',
      args: [...WRANGLER, ...step.args],
      cwd: dir,
    });
    if (out.code === 0) done.push(step.label);
    else if (ALREADY_GONE.test(`${out.stdout}\n${out.stderr}`)) {
      done.push(`${step.label}（すでに無い）`);
      warnings.push(
        `「${step.label}」は、wrangler の出力の文言（not found 系）で、すでに無いと判断しました。文言に頼った判断です。違っていたら、Cloudflare のダッシュボードで確かめてください`,
      );
    } else
      return failure([`wrangler の「${step.label}」に失敗しました（終了コード ${out.code}）`, tail(out, [])], {
        ...base,
        backup,
        done,
        remaining: steps.slice(i).map((s) => s.label),
        warnings,
        next: ['原因を直して、同じコマンドを、もう一度実行してください（済んだ手順は、飛ばされます）'],
      });
  }

  // 接続先（url）と、「設定済み」の目印を消す：Worker を消すとシークレットも消えるので、再デプロイで、渡し直しになる。user・auth は残す
  const config = readHostConfig(root);
  if (!config.ok) return failure(config.errors, { ...base, backup, done, remaining: [] });
  if (config.value.url !== undefined || config.value.adminsSet || config.value.sessionSecretSet) {
    const saved = updateHostConfig(root, { url: undefined, adminsSet: undefined, sessionSecretSet: undefined });
    if (!saved.ok) return failure(saved.errors, { ...base, backup, done, remaining: [] });
  }
  return {
    ok: true,
    dryRun: false,
    ...base,
    backup,
    done,
    remaining: [],
    warnings,
    next: [
      ...(config.value.auth === 'access'
        ? [
            'Cloudflare Zero Trust のダッシュボードで、Access のアプリケーションと、サービストークンを消してください（このコマンドでは、消していません）',
          ]
        : []),
      'Durable Objects・シークレット・カスタムドメインが、Cloudflare に残っていないかを、ダッシュボードで確かめてください（確かめていません）',
      ...(flags.keepData
        ? [
            `D1「${databaseName}」は、消していません（--keep-data）。いらなければ: npx wrangler d1 delete ${databaseName}`,
          ]
        : []),
      `手元の ${dirName}/・管理者の一覧（admins.txt など）${backup ? `・バックアップ（${backup.dir}）` : ''}は、消していません。いらないものを、手で消してください`,
      ...(flags.keepData
        ? []
        : [
            `もう一度デプロイするときは、${dirName}/wrangler.jsonc の "database_id" を、空 "" に戻してください（D1 を作り直します）`,
          ]),
    ],
  };
}

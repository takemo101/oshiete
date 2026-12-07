// `host init [--dir oshiete-host] [--name <worker 名>] [--force]`：`<root>/oshiete-host/` を、`skills/oshiete/host/` から作る。
import fs from 'node:fs';
import path from 'node:path';
import type { Args } from '../../args';
import { type CliContext, failure, type Output, projectRoot } from '../../context';
import { readInputText, writeOutputFile } from '../../prepare';
import { ensureRoomSetup } from './wrangler-config';

export const DEFAULT_DIR = 'oshiete-host';
const NAME_PLACEHOLDER = '__WORKER_NAME__';
const FALLBACK_NAME = 'oshiete-host';
/** Worker の名前：小文字・数字・ハイフン（両端はハイフンでない）。63 文字まで */
const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** プロジェクトのディレクトリ名を、Worker の名前にする（使えない文字は `-`） */
export function workerNameFrom(dir: string): string {
  const name = dir
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 54)
    .replace(/-+$/g, '');
  return name === '' ? FALLBACK_NAME : name;
}

const GITIGNORE = '.wrangler/\nnode_modules/\n';

/** `dir` の下の、ファイルの相対パス（`/` 区切り）を、すべて集める */
function listFiles(dir: string, prefix = ''): string[] {
  const files: string[] = [];
  for (const e of fs.readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix === '' ? e.name : `${prefix}/${e.name}`;
    if (e.isDirectory()) files.push(...listFiles(dir, rel));
    else if (e.isFile()) files.push(rel);
  }
  return files.sort();
}

export function init(args: Args, ctx: CliContext): Output {
  const root = projectRoot(args.flags, ctx.cwd);
  const dirName = args.flags.dir ?? DEFAULT_DIR;
  const dir = path.resolve(root, dirName);
  const name = args.flags.name ?? workerNameFrom(path.basename(root));
  if (!WORKER_NAME.test(name))
    return failure([
      `--name が使えません: ${JSON.stringify(name)}（小文字・数字・ハイフンだけ。先頭と末尾はハイフンにしない。63 文字まで）`,
    ]);

  const tpl = ctx.host.templateDir;
  const template = path.join(tpl, 'wrangler.template.jsonc');
  const publicSrc = path.join(tpl, 'public');
  for (const need of [path.join(tpl, 'worker.js'), path.join(tpl, 'schema.sql'), template, publicSrc]) {
    if (!fs.existsSync(need))
      return failure([
        `ホスト型の部品がありません: ${need}（oshiete を、入れ直してください。ソースからなら、pnpm build を実行します）`,
      ]);
  }

  // 作るファイル（相対パス）。wrangler.jsonc と .gitignore は、利用者が手を入れるので、--force でも、既にあれば残す
  const refreshed = ['worker.js', 'schema.sql', ...listFiles(publicSrc).map((f) => `public/${f}`)];
  const kept = ['wrangler.jsonc', '.gitignore'].filter((f) => fs.existsSync(path.join(dir, f)));
  const existing = [...refreshed, 'wrangler.jsonc', '.gitignore'].filter((f) => fs.existsSync(path.join(dir, f)));
  if (existing.length > 0 && !args.flags.force)
    return failure([
      `${dirName}/ に、すでにファイルがあります（${existing.slice(0, 3).join('、')}${existing.length > 3 ? ' ほか' : ''}）。上書きしません`,
      'worker.js・schema.sql・public/ を、新しい版に更新するなら、--force を付けます（wrangler.jsonc・.gitignore は、残します）',
    ]);

  for (const rel of refreshed) {
    const from = rel.startsWith('public/') ? path.join(publicSrc, rel.slice('public/'.length)) : path.join(tpl, rel);
    const to = path.join(dir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
  if (!kept.includes('wrangler.jsonc'))
    writeOutputFile(
      path.join(dir, 'wrangler.jsonc'),
      fs.readFileSync(template, 'utf8').replaceAll(NAME_PLACEHOLDER, name),
    );
  if (!kept.includes('.gitignore')) writeOutputFile(path.join(dir, '.gitignore'), GITIGNORE);

  // 古い wrangler.jsonc（残したもの）に、共同回答の部屋（ROOM）の設定が無ければ足す
  const notes: string[] = [];
  const warnings: string[] = [];
  if (kept.includes('wrangler.jsonc')) {
    const file = path.join(dir, 'wrangler.jsonc');
    const text = readInputText(file, `${dirName}/wrangler.jsonc`);
    if (!text.ok) return failure(text.errors);
    const room = ensureRoomSetup(text.value, `${dirName}/wrangler.jsonc`);
    if (!room.ok) return failure(room.errors);
    if (room.value.added.length > 0) {
      writeOutputFile(file, room.value.text);
      notes.push(
        `wrangler.jsonc に、共同回答の部屋（Durable Object ROOM）の設定を足しました: ${room.value.added.join('、')}`,
      );
      if (room.value.commentsLost) warnings.push('wrangler.jsonc を組み直したので、コメントが消えました');
    }
  }

  return {
    ok: true,
    dir,
    name,
    notes,
    warnings,
    files: [...refreshed, ...['wrangler.jsonc', '.gitignore'].filter((f) => !kept.includes(f))],
    kept,
    next: [
      'Cloudflare にログインする（初回だけ）: npx --yes wrangler login',
      '管理者を決める（1 行に 1 人：ユーザー名:パスワード）: admins.txt を作り、リポジトリに入れない（.gitignore に足す）',
      `デプロイする: oshiete host deploy --admins-file admins.txt${dirName === DEFAULT_DIR ? '' : ` --dir ${dirName}`}`,
      'アンケートを公開する: OSHIETE_HOST_PASSWORD=… oshiete host publish survey.json --share distribute --user <ユーザー名>',
      '手元で試すだけなら: OSHIETE_ADMINS=ユーザー名:パスワード oshiete host dev',
      '管理者を Cloudflare Access で守るなら（Basic の代わり）: oshiete host deploy --auth access --access-team <チーム名> --admins-file admins.txt（管理者の一覧は、メールアドレスと token:<クライアント ID>）。Access のアプリケーションの作り方は、そのデプロイの出力の next に出ます',
    ],
  };
}

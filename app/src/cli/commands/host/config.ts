// `<root>/.oshiete/host.json`：ホスト型の接続先と、デプロイの目印。管理者のパスワード・Worker のシークレットは、置かない。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ensureBase, errnoOf, oshieteDir, writeFileAtomic } from '../../../server/files';
import { fail, ok, type Result } from '../../../shared';
import { AuthModeSchema } from './auth';

const ConfigSchema = z.object({
  url: z.string().optional(),
  /** 管理者の認証の方式（なければ basic）。`access` では、`user` は使わない */
  auth: AuthModeSchema.optional(),
  user: z.string().optional(),
  /** `OSHIETE_SESSION_SECRET` を、設定済み（作り直すと、回答者のクッキーが無効になるので、1 回だけ作る） */
  sessionSecretSet: z.boolean().optional(),
  /** `OSHIETE_ADMINS` を、設定済み（再デプロイのとき、もう一度渡さなくてよい） */
  adminsSet: z.boolean().optional(),
});
export type HostConfig = z.infer<typeof ConfigSchema>;

export const hostConfigFile = (root: string): string => path.join(oshieteDir(root), 'host.json');

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** ホストの URL を、`https://host[/base]`（末尾に / なし）にそろえる。http は、手元（loopback）だけ（パスワードを平文で送らない） */
export function normalizeBaseUrl(text: string): Result<string, string> {
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return fail(`URL を読めません: ${JSON.stringify(text)}（https://… の形で指定してください）`);
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOOPBACK.has(u.hostname)))
    return fail(
      `URL は https:// で始めてください: ${JSON.stringify(text)}（http:// は、手元の 127.0.0.1・localhost だけです）`,
    );
  if (u.username || u.password) return fail('URL に、ユーザー名・パスワードを入れないでください（環境変数で渡します）');
  return ok(`${u.origin}${u.pathname.replace(/\/+$/, '')}`);
}

/** 設定を読む。ファイルがなければ、空の設定。壊れていれば、失敗 */
export function readHostConfig(root: string): Result<HostConfig, string> {
  const file = hostConfigFile(root);
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return errnoOf(e) === 'ENOENT' ? ok({}) : fail(`${file} を読めません: ${e instanceof Error ? e.message : e}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return fail(`${file} を JSON として読めません: ${e instanceof Error ? e.message : e}`);
  }
  const parsed = ConfigSchema.safeParse(raw);
  return parsed.success
    ? ok(parsed.data)
    : fail(`${file} の形が違います: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('、')}`);
}

/** 設定の一部を書き換えて保存する（読めない設定は、上書きしない） */
export function updateHostConfig(root: string, patch: HostConfig): Result<HostConfig, string> {
  const current = readHostConfig(root);
  if (!current.ok) return current;
  const next: HostConfig = { ...current.value, ...patch };
  ensureBase(root);
  writeFileAtomic(hostConfigFile(root), `${JSON.stringify(next, null, 2)}\n`);
  return ok(next);
}

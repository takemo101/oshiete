// 動いているサーバーの情報 `<root>/.oshiete/.server.json`：書き手（serve・テストの内蔵サーバー）と読み手（CLI）の、形の置き場。
// 合言葉（token）を含むので、0600。
import fs from 'node:fs';
import { z } from 'zod';
import { readJsonFile, serverFile, writeJsonAtomic } from './files';

const Written = z.object({
  pid: z.number().int(),
  port: z.number().int(),
  token: z.string(),
  root: z.string(),
  startedAt: z.string(),
});

/** 書く形 */
export type ServerInfoFile = z.infer<typeof Written>;

/** 読む形：root・startedAt は、読み手が使わない（古いファイルも読む） */
const Read = Written.partial({ root: true, startedAt: true });

/** CLI が、サーバーへつなぐのに使う情報 */
export interface ServerInfo {
  readonly pid: number;
  readonly port: number;
  readonly token: string;
}

export function writeServerInfo(root: string, info: ServerInfoFile): void {
  writeJsonAtomic(serverFile(root), info, 0o600);
}

/** `.server.json` を読む。なければ・壊れていれば undefined（動いているサーバーは、ない扱い：起動し直せば、書き直される） */
export function readServerInfo(root: string): ServerInfo | undefined {
  try {
    const info = Read.safeParse(readJsonFile(serverFile(root)));
    return info.success ? info.data : undefined;
  } catch {
    return undefined;
  }
}

/** `.server.json` を消す（なくても、よい） */
export function removeServerInfo(root: string): void {
  fs.rmSync(serverFile(root), { force: true });
}

/** `.server.json` が、そのプロセスのものなら消す（あとから起きた別のサーバーの情報は、消さない） */
export function removeServerInfoIf(root: string, pid: number): void {
  if (readServerInfo(root)?.pid === pid) removeServerInfo(root);
}

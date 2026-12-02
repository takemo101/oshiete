// 保存先（`<root>/.oshiete/`）の場所と、壊れない書き込み。ファイルの I/O の Fault（書けない・壊れている）は、ここと FileSessionRepository の境界で扱う。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const oshieteDir = (root: string): string => path.join(root, '.oshiete');
export const sessionDir = (root: string, session: string): string => path.join(oshieteDir(root), session);
/** 動いているサーバーの情報（合言葉を含むので、0600） */
export const serverFile = (root: string): string => path.join(oshieteDir(root), '.server.json');
export const serverLogFile = (root: string): string => path.join(oshieteDir(root), '.server.log');

const pad = (n: number): string => String(n).padStart(3, '0');
/** 「AI に送る」ごとの回答ファイル：`rounds/001.md`・`rounds/001.json` */
export const roundFile = (dir: string, n: number, ext: '.md' | '.json'): string =>
  path.join(dir, 'rounds', pad(n) + ext);
/** 最新の回答ファイル */
export const answersFile = (dir: string): string => path.join(dir, 'answers.md');

/** ファイルが変わったかの目印（巨大なファイルを、変わるまで読み直さない）。なければ undefined。inode・大きさ・更新時刻が、変わっていなければ、同じ `key` */
export function fileStamp(file: string): { readonly key: string; readonly mtimeMs: number } | undefined {
  try {
    const st = fs.statSync(file);
    return { key: `${st.ino}:${st.size}:${st.mtimeMs}`, mtimeMs: st.mtimeMs };
  } catch (e) {
    if (errnoOf(e) === 'ENOENT') return undefined;
    throw e;
  }
}

/** `.oshiete/` と、中身をコミットさせない `.gitignore`（`*`）を作る */
export function ensureBase(root: string): string {
  const base = oshieteDir(root);
  fs.mkdirSync(base, { recursive: true });
  const gitignore = path.join(base, '.gitignore');
  if (!fs.existsSync(gitignore)) fs.writeFileSync(gitignore, '*\n');
  return base;
}

/** 一時ファイルに書いてから rename する（読む側が、書き込み途中のファイルを見ない） */
export function writeFileAtomic(file: string, data: string | Uint8Array, mode?: number): void {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, data, mode === undefined ? undefined : { mode });
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

export function writeJsonAtomic(file: string, value: unknown, mode?: number): void {
  writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`, mode);
}

/** JSON のファイルを読む。ファイルがなければ undefined。読めない・JSON でないときは、ファイル名つきで投げる（保存先の破損は、Fault） */
export function readJsonFile(file: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (errnoOf(e) === 'ENOENT') return undefined;
    throw new Error(`${file} を読めません: ${(e as Error).message}`);
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`${file} は、JSON として読めません: ${(e as Error).message}`);
  }
}

/** システムコールの失敗の種類（`ENOENT` など）。errno を持たない値は undefined */
export const errnoOf = (e: unknown): string | undefined =>
  typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' ? e.code : undefined;

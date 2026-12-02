import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 後始末つきの一時ディレクトリ（realpath：macOS の /var → /private/var を解く） */
export function tmpDir(prefix = 'oshiete-test-'): string {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

export const rmTmp = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true });

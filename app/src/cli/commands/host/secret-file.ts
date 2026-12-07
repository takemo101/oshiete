// 秘密を含むファイル（招待の URL の一覧）の書き出し。画面・ログに出さず、権限 600 のファイルにだけ書く。
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../../../server/files';
import { fail, ok, type Result } from '../../../shared';

const MODE = 0o600;

/**
 * 書く前の確認：既にあるなら、`--force` がなければ失敗。ディレクトリは、作れること。
 * 招待者を作る・URL を再発行する**前**に呼ぶ（作ったあとで書けないと、URL が失われる）。
 */
export function checkSecretOut(out: string, force: boolean): Result<void, string> {
  if (!force && fs.existsSync(out)) return fail(`${out} が、既にあります。上書きするなら --force を付けてください`);
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
  } catch (e) {
    return fail(`${out} を書けません: ${e instanceof Error ? e.message : String(e)}`);
  }
  return ok(undefined);
}

/** 権限 600 で書く（一時ファイル → rename。既存の `--force` の上書きも、600 になる）。失敗の理由に、中身は含めない */
export function writeSecretFile(out: string, data: string): Result<void, string> {
  try {
    writeFileAtomic(out, data, MODE);
    fs.chmodSync(out, MODE);
  } catch (e) {
    return fail(`${out} を書けません: ${e instanceof Error ? e.message : String(e)}`);
  }
  return ok(undefined);
}

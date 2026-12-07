// 秘密を含むファイル（招待の URL の一覧）の書き出し。画面・ログに出さず、権限 600 のファイルにだけ書く。
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../../../server/files';
import { fail, ok, type Result } from '../../../shared';
import type { Args } from '../../args';

const MODE = 0o600;

/**
 * `--out` を決める：なければ失敗（秘密を、画面に出さないので、出力先が必須）。あれば、パスを解決し、作る前に、書けることを確かめる。
 * `usage`＝使い方の文、`secret`＝書く秘密の呼び名（エラー文に出す：「招待の URL」など）。
 */
export function resolveSecretOut(args: Args, cwd: string, usage: string, secret: string): Result<string, string> {
  if (!args.flags.out)
    return fail(
      `--out <file> が必要です（使い方: oshiete ${usage}）。${secret}は、画面に出さず、このファイル（権限 600）にだけ書きます`,
    );
  const out = path.resolve(cwd, args.flags.out);
  const checked = checkSecretOut(out, args.flags.force);
  return checked.ok ? ok(out) : checked;
}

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

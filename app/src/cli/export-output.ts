// 書き出し（`export`・`host export`）の出力先：既にあるファイルは、`--force` がなければ上書きしない。
// 元の定義（intent つき）が、同じ名前（`<id>.survey.json`）で手元にあることが多く、顧客向けの定義で、うっかり上書きしないため。
import fs from 'node:fs';
import path from 'node:path';
import { fail, ok, type Result, type SurveyJson, stripForCustomer } from '../shared';
import { writeOutputFile } from './prepare';

/** 定義（pretty-print・2 スペース・末尾に改行）。`oshiete check`・`build`・`host publish` に、そのまま渡せる */
export const definitionText = (definition: unknown): string => `${JSON.stringify(definition, null, 2)}\n`;

/** 定義に、AI 専用のキー（intent など）が入っているか（顧客向けにすると、変わるか） */
export const hasAiOnlyKeys = (raw: SurveyJson): boolean =>
  JSON.stringify(stripForCustomer(raw)) !== JSON.stringify(raw);

/** 出力先の絶対パス。`-o` がなければ、現在のディレクトリの `defaultName` */
export const exportPath = (cwd: string, out: string | undefined, defaultName: string): string =>
  path.resolve(cwd, out ?? defaultName);

/** 書く（ディレクトリがなければ作る）。既にあって `force` でないときは、失敗（何も書かない） */
export function writeExportFile(out: string, data: string, force: boolean): Result<void, string> {
  if (!force && fs.existsSync(out)) return fail(`${out} が、既にあります。上書きするなら --force を付けてください`);
  writeOutputFile(out, data);
  return ok(undefined);
}

// draw.io の図の描画の本体（XML → モデル → SVG）。**動的 import で読む**（`use-drawio.ts`）：図のない定義では、実行時に何も払わない。
// 想定内の失敗（壊れた XML・上限超え・展開できない圧縮）は、理由つきの Result。成功に見せかけない。
import { fail, ok, type Result } from '../../../shared';
import { DrawioError } from './error';
import { inflateDiagram } from './inflate';
import { LIMITS } from './limits';
import { buildModel } from './model';
import { buildSvg, type DrawioSvg, FONT } from './svg';
import { canvasMeasure, type Measure } from './text';
import type { Theme } from './types';
import { pageOf } from './xml';

let measure: Measure | null = null;

async function draw(source: string, theme: Theme): Promise<DrawioSvg> {
  const xml = source.trim();
  if (!xml) throw new DrawioError('図の XML が空です');
  if (xml.length > LIMITS.xml) throw new DrawioError(`XML が大きすぎます（上限 ${LIMITS.xml / 1000}KB）`);
  const first = pageOf(xml);
  const page = first.kind === 'compressed' ? pageOf(await inflateDiagram(first.text)) : first;
  if (page.kind !== 'model') throw new DrawioError('圧縮された図を展開できません');
  const model = buildModel(page.model, first.pages);
  if (model.items.length === 0) throw new DrawioError('描く図形がありません（セルがありません）');
  measure ??= canvasMeasure(FONT);
  return buildSvg(model, { theme, measure });
}

/** XML の文字列から、図（SVG）を作る。理由は、利用者に見せる文言 */
export async function renderDrawio(source: string, theme: Theme): Promise<Result<DrawioSvg, string>> {
  try {
    return ok(await draw(source, theme));
  } catch (cause) {
    if (cause instanceof DrawioError) return fail(cause.message);
    throw cause;
  }
}

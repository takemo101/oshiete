// 単体 HTML の組み立ての、ファイルを読む部分（Node）：`public/app.html`（画面の雛形）・mermaid.min.js を読む。
// 組み立て（`renderHtml`・`renderOfflineHtml`）は、shared/page（Workers でも動く）。プレースホルダの意味もそちら。
import fs from 'node:fs';
import path from 'node:path';
import { missingPlaceholder } from '../shared';
import { errnoOf } from './files';

function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error(`${file} を読めません: ${errnoOf(e) === 'ENOENT' ? 'ファイルがありません' : (e as Error).message}`);
  }
}

/** 画面の雛形（`public/app.html`）を読む。プレースホルダが足りなければ、投げる */
export function loadTemplate(publicDir: string): string {
  const file = path.join(publicDir, 'app.html');
  const template = readText(file);
  const missing = missingPlaceholder(template);
  if (missing !== undefined) throw new Error(`${file} に ${missing} がありません`);
  return template;
}

/** mermaid.min.js（同梱の大きな JS）の中身を読む。`<script>` にするのは、`renderOfflineHtml` */
export function loadMermaidSource(publicDir: string): string {
  return readText(path.join(publicDir, 'mermaid.min.js'));
}

// compare のプレビュー（image / html / mermaid / code / markdown）。検査と、ピンの「どこ」の呼び名。
import type { Pin } from '../answers/types';
import { asList, isObject, isString, pick } from '../json';
import { assertNever } from '../result';
import type { IssueCollector } from './issues';
import type { CompareQuestion, PreviewBlock } from './types';

export const BLOCK_TYPES: readonly PreviewBlock['type'][] = ['image', 'html', 'mermaid', 'code', 'markdown'];

export const BLOCK_LABEL: Record<PreviewBlock['type'], string> = {
  image: '画像',
  html: 'モックアップ',
  mermaid: '図',
  code: 'コード',
  markdown: '説明',
};

const MAX_BLOCKS = 8;

/** 種類ごとの、必須の項目名 */
const requiredField = (type: PreviewBlock['type']): 'src' | 'code' | 'content' =>
  type === 'image' ? 'src' : type === 'code' ? 'code' : 'content';

/** プレビューの配列。文字列は markdown ブロック 1 つ。1〜8 個 */
export function parsePreview(value: unknown, at: string, e: IssueCollector): PreviewBlock[] {
  const raw = isString(value) ? [{ type: 'markdown', content: value }] : asList(value);
  if (!raw?.length) {
    e.error(at, 'preview（プレビューの配列。image / html / mermaid / code / markdown）が必要です');
    return [];
  }
  if (raw.length > MAX_BLOCKS) e.error(at, `プレビューは ${MAX_BLOCKS} 個までです`);
  const out: PreviewBlock[] = [];
  raw.forEach((b, i) => {
    const bp = `${at}[${i}]`;
    const type = isObject(b) ? pick(b.type, BLOCK_TYPES) : undefined;
    if (!isObject(b) || !type) {
      const given = isObject(b) && b.type ? `"${String(b.type)}" は使えません。` : '';
      e.error(`${bp}.type`, `${given}${BLOCK_TYPES.join(' / ')} のどれか`);
      return;
    }
    const field = requiredField(type);
    const body = b[field];
    if (!isString(body) || !body.trim()) {
      e.error(`${bp}.${field}`, '必要です');
      return;
    }
    switch (type) {
      case 'image':
        out.push({
          type,
          src: body,
          alt: isString(b.alt) ? b.alt : undefined,
          caption: isString(b.caption) ? b.caption : undefined,
        });
        return;
      case 'html':
        out.push({ type, content: body, height: typeof b.height === 'number' ? b.height : undefined });
        return;
      case 'mermaid':
        out.push({ type, content: body });
        return;
      case 'code':
        out.push({ type, code: body, lang: isString(b.lang) ? b.lang : undefined });
        return;
      case 'markdown':
        out.push({ type, content: body });
        return;
      default:
        assertNever(type);
    }
  });
  return out;
}

/** 「案 A・画像 2」のような、プレビューの呼び名（同じ種類が複数あるときだけ、その中の通し番号） */
export function pinWhere(q: CompareQuestion, pin: Pick<Pin, 'opt' | 'block'>): string {
  const o = q.options.find((x) => x.id === pin.opt);
  if (!o) return String(pin.opt);
  const blocks = o.preview ?? [];
  const b = blocks[pin.block];
  if (!b) return o.label;
  const n = blocks.slice(0, pin.block + 1).filter((x) => x.type === b.type).length;
  const same = blocks.filter((x) => x.type === b.type).length;
  return `${o.label}・${BLOCK_LABEL[b.type]}${same > 1 ? ` ${n}` : ''}`;
}

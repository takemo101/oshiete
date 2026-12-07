// draw.io の図 1 つの描画の状態。描画の本体（`render.ts`）は、**初めて図が出たときに、動的 import で読む**。
// 描いた SVG は、外観とソースをキーに覚える（再表示のたびに、組み直さない）。失敗も覚える。
import { useEffect, useReducer } from 'react';
import { fail, type Result } from '../../../shared';
import { useAppearance } from '../../appearance';
import type { DrawioSvg } from './svg';
import type { Theme } from './types';

export type DrawioDrawing =
  | { readonly status: 'pending' }
  | { readonly status: 'done'; readonly figure: DrawioSvg }
  | { readonly status: 'failed'; readonly reason: string };

const PENDING: DrawioDrawing = { status: 'pending' };
const CACHE_MAX = 60;
const cache = new Map<string, Exclude<DrawioDrawing, { status: 'pending' }>>();

const keyOf = (theme: Theme, source: string): string => `${theme}\n${source}`;

/** 描画の本体を読んで、描く。想定外の失敗（読み込みの失敗・バグ）は、画面に「描けなかった」と出して、記録する */
async function draw(source: string, theme: Theme): Promise<Result<DrawioSvg, string>> {
  try {
    const { renderDrawio } = await import('./render');
    return await renderDrawio(source, theme);
  } catch (cause) {
    console.error('oshiete: draw.io の図の描画で、想定外の失敗が起きました', cause);
    return fail('描画中にエラーが起きました');
  }
}

/** 図を描いて、描画の状態を返す（`source`・外観が変われば、描き直す） */
export function useDrawio(source: string): DrawioDrawing {
  const theme = useAppearance();
  const key = keyOf(theme, source);
  const [, settled] = useReducer((n: number) => n + 1, 0);
  const hit = cache.get(key);

  useEffect(() => {
    if (cache.has(key)) return;
    let current = true;
    void draw(source, theme).then((result) => {
      if (cache.size >= CACHE_MAX) cache.clear();
      cache.set(
        key,
        result.ok ? { status: 'done', figure: result.value } : { status: 'failed', reason: result.errors.join('、') },
      );
      if (current) settled();
    });
    return () => {
      current = false;
    };
  }, [key, source, theme]);

  return hit ?? PENDING;
}

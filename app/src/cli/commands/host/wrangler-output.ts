// wrangler（`npx --yes wrangler`）の呼び出しと、出力の扱い：引数は配列で渡し、出力から、秘密を伏せて、最後の数行だけを取り出す。
import type { ProcessOutcome } from './env';

export const WRANGLER = ['--yes', 'wrangler'] as const;
const TAIL_LINES = 12;

/** 出力から、伏せたい文字を除いて、最後の数行だけにする */
export function tail(out: ProcessOutcome, secrets: readonly string[]): string {
  let text = `${out.stdout}\n${out.stderr}`;
  for (const s of secrets) if (s.length >= 4) text = text.replaceAll(s, '***');
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .slice(-TAIL_LINES)
    .join('\n');
}

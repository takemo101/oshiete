// 入力欄の「下書き」。入力中の文字は、そのまま見せ（空白だけ・「1.」のような途中の入力も、消さない）、
// 外（読み込み・やり直し・別の端末）から値が変わったときだけ、下書きを置き換える。
import { useState } from 'react';

/**
 * @param external 回答に入っている文字（空なら ''）
 * @param stored   下書きが、回答に入るときの形（例：空白だけの補足は ''）。外の値がこれと同じなら、下書きは、そのまま
 */
export function useDraft(
  external: string,
  stored: (draft: string) => string = (d) => d,
): readonly [string, (next: string) => void] {
  const [draft, setDraft] = useState(external);
  const [seen, setSeen] = useState(external);
  if (external !== seen) {
    setSeen(external);
    if (external !== stored(draft)) setDraft(external);
  }
  return [draft, setDraft];
}

/** 空白だけの文は、回答に入らない（補足・「その他」） */
export const blankIsEmpty = (text: string): string => (text.trim() === '' ? '' : text);

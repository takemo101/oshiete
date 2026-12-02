// 「選んだら、自動で次へ」の対象。1 問ずつの画面で、1 回の操作で答えが決まる質問（単一選択・はい／いいえ・段階のボタン）だけ。
// スライダー・ドロップダウンは、動かしている途中のことがあるので、対象外。
import { assertNever, type Question } from '../../shared';

export function advancesOnPick(q: Question): boolean {
  switch (q.type) {
    case 'single':
      return q.style !== 'dropdown';
    case 'yesno':
      return true;
    case 'scale':
      return q.style !== 'slider';
    case 'multi':
    case 'text':
    case 'number':
    case 'date':
    case 'rank':
    case 'matrix':
    case 'allocate':
    case 'list':
    case 'compare':
    case 'info':
      return false;
    default:
      return assertNever(q);
  }
}

// 回答の見せ方（`AnswerView`）の、種類ごとの部品が受ける props。
import type { AnswerView } from '../../../shared';

export interface ViewOf<K extends AnswerView['kind']> {
  readonly view: Extract<AnswerView, { readonly kind: K }>;
}

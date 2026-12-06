// 共同回答：質問のカードの、入力部品に触れている（フォーカスがある）ことを、ストアに知らせる。テキスト欄にいるときは、「入力中」。
// 質問の題（ページを移ったときに、フォーカスが移る）は、触っているとは言えない：数えない。
import type { FocusEvent } from 'react';
import type { QuestionId } from '../../../shared';
import { useAppStore } from '../../store/context';

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color', 'image']);
const CONTROLS = 'input, textarea, select, button, [role="radio"], [role="checkbox"], [role="slider"], [role="button"]';

const isTextControl = (el: EventTarget): boolean =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type));

const isControl = (el: EventTarget): boolean => el instanceof Element && el.matches(CONTROLS);

/** カードの `onFocus`・`onBlur` に渡す。共同回答でなければ、何もしない（ストアが、無視する） */
export function useRoomFocus(qid: QuestionId) {
  const store = useAppStore();
  return {
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (isControl(e.target)) store.getState().focusQuestion(qid, isTextControl(e.target));
    },
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget)) store.getState().blurQuestion(qid);
    },
  };
}

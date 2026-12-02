// ページを移ったとき・飛んだとき・必須の警告を出したときの、スクロールとフォーカス（ストアの `focus` の合図を、1 回ずつ実行する）。
import { type RefObject, useEffect } from 'react';
import { useApp } from '../../store/context';
import { cardIdOf, titleIdOf } from '../question/anchors';

const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useFocusRequests(main: RefObject<HTMLElement | null>): void {
  const focus = useApp((s) => s.focus);
  useEffect(() => {
    const root = main.current;
    if (focus.seq === 0 || !root) return;
    const behavior = reducedMotion() ? 'auto' : 'smooth';
    const { target } = focus;
    if (target.kind === 'top') {
      window.scrollTo(0, 0);
      const heading = root.querySelector<HTMLElement>('.q .q-title') ?? root.querySelector<HTMLElement>('[data-focus]');
      (heading ?? root).focus({ preventScroll: true });
      return;
    }
    const card = document.getElementById(cardIdOf(target.id));
    if (!card) return;
    if (target.kind === 'question') {
      card.scrollIntoView({ block: 'start', behavior });
      (document.getElementById(titleIdOf(target.id)) ?? card).focus({ preventScroll: true });
    } else {
      card.scrollIntoView({ block: 'center', behavior });
      card
        .querySelector<HTMLElement>('.q-body button, .q-body input, .q-body textarea, .q-body select')
        ?.focus({ preventScroll: true });
    }
  }, [focus, main]);
}

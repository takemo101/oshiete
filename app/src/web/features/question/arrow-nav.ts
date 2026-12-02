// ラジオ・チェックの並びを、矢印キーで移る（押せるボタンの間を、ぐるっと）。
import type { KeyboardEvent } from 'react';

const STEP: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

export const arrowNavigation =
  (itemSelector: string) =>
  (e: KeyboardEvent<HTMLElement>): void => {
    const step = STEP[e.key];
    if (step === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(itemSelector)).filter(
      (el) => !(el instanceof HTMLButtonElement && el.disabled),
    );
    const active = document.activeElement;
    const at = active instanceof HTMLElement ? items.indexOf(active) : -1;
    if (at < 0) return;
    e.preventDefault();
    items[(at + step + items.length) % items.length]?.focus();
  };

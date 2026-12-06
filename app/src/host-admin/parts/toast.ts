// 短い知らせ（画面の下に出て、数秒で消える）。読み上げは、`role="status"` の領域に足すことで行う。
import { el } from '../element';

const VISIBLE_MS = 4000;

export interface Toaster {
  readonly node: HTMLElement;
  readonly show: (message: string) => void;
}

export function createToaster(): Toaster {
  const node = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  return {
    node,
    show: (message) => {
      const toast = el('p', { class: 'toast' }, message);
      node.append(toast);
      setTimeout(() => toast.remove(), VISIBLE_MS);
    },
  };
}

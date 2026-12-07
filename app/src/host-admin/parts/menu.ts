// 「…」のメニュー（`aria-haspopup="menu"`）。矢印キー・Home・End・Escape・外のクリックに対応する。
import { el, on } from '../element';
import { type IconName, icon } from '../icons';

export interface MenuItem {
  readonly label: string;
  readonly icon: IconName;
  readonly danger?: boolean;
  /** 移動（`href`）か、実行（`run`）のどちらか */
  readonly href?: string;
  /** `href` を、ダウンロードとして開くときの保存名 */
  readonly download?: string;
  readonly run?: () => void;
  /** 選択式（`role="menuitemradio"`）のとき、いま選ばれているか（開くたびに、読み直す） */
  readonly checked?: () => boolean;
}

export function menuButton(label: string, items: readonly MenuItem[], triggerIcon: IconName = 'more'): HTMLElement {
  const list = el('ul', { class: 'menu-list', role: 'menu', 'aria-label': label, hidden: true });
  const button = el(
    'button',
    { type: 'button', class: 'icon-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label },
    icon(triggerIcon, 18),
  );
  const root = el('div', { class: 'menu' }, button, list);

  const nodes: HTMLElement[] = items.map((item) => {
    const selectable = item.checked !== undefined;
    const check = selectable ? icon('check', 16) : null;
    check?.classList.add('menu-check');
    const content = [icon(item.icon, 16), el('span', {}, item.label), check];
    const cls = item.danger === true ? 'menu-item danger' : 'menu-item';
    if (selectable) {
      return el(
        'button',
        { type: 'button', class: cls, role: 'menuitemradio', 'aria-checked': 'false', tabindex: '-1' },
        ...content,
      );
    }
    return item.href !== undefined
      ? el('a', { class: cls, role: 'menuitem', href: item.href, download: item.download, tabindex: '-1' }, ...content)
      : el('button', { type: 'button', class: cls, role: 'menuitem', tabindex: '-1' }, ...content);
  });
  nodes.forEach((node, i) => {
    const item = items[i];
    on(node, 'click', () => {
      close(false);
      item?.run?.();
    });
    list.append(el('li', { role: 'none' }, node));
  });

  const onDocumentClick = (event: MouseEvent): void => {
    if (event.target instanceof Node && !root.contains(event.target)) close(false);
  };
  function close(focusButton: boolean): void {
    if (list.hidden) return;
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', onDocumentClick);
    if (focusButton) button.focus();
  }
  /** 選択式の項目の、いまの選びを映す */
  const sync = (): void => {
    nodes.forEach((node, i) => {
      const checked = items[i]?.checked;
      if (checked !== undefined) node.setAttribute('aria-checked', String(checked()));
    });
  };
  function open(): void {
    sync();
    list.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', onDocumentClick);
    nodes[0]?.focus();
  }
  const move = (delta: number): void => {
    const at = nodes.findIndex((n) => n === document.activeElement);
    nodes[(at + delta + nodes.length) % nodes.length]?.focus();
  };

  on(button, 'click', () => (list.hidden ? open() : close(true)));
  on(button, 'keydown', (event) => {
    if (event.key === 'ArrowDown' && list.hidden) {
      event.preventDefault();
      open();
    }
  });
  on(list, 'keydown', (event) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        return move(1);
      case 'ArrowUp':
        event.preventDefault();
        return move(-1);
      case 'Home':
        event.preventDefault();
        return nodes[0]?.focus();
      case 'End':
        event.preventDefault();
        return nodes.at(-1)?.focus();
      case 'Escape':
        event.preventDefault();
        return close(true);
      case 'Tab':
        return close(false);
    }
  });
  return root;
}

// ヘッダーの「AI からのメッセージ」のベル（AI モードだけ）。未読があると、数の印が付く。押すと、モーダルで読める（画面を、ふさがない）。

import { useApp, useAppStore } from '../../store/context';
import { unreadMessageIds } from '../../store/derive';
import { BellIcon } from '../chrome/icons';

export function MessageBell() {
  const store = useAppStore();
  const messages = useApp((s) => s.messages);
  const read = useApp((s) => s.dismissedMessage);
  const unread = unreadMessageIds(messages, read).length;
  return (
    <button
      type="button"
      className="icon-btn bell-btn"
      aria-label={unread > 0 ? `AI からのメッセージ（未読 ${unread} 件）` : 'AI からのメッセージ'}
      title="AI からのメッセージ"
      data-unread={unread > 0 ? '' : undefined}
      onClick={() => store.getState().openConversation()}
    >
      <BellIcon />
      {unread > 0 ? (
        <span className="bell-badge" aria-hidden="true">
          {unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </button>
  );
}

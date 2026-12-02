// 重なりの画面（ブラウザ標準の `<dialog>`：Esc・フォーカスの閉じ込め・背面の無効化は、標準に任せる）。
import { type ReactNode, useEffect, useRef } from 'react';

interface DialogProps {
  readonly className?: string;
  readonly label?: string;
  readonly labelledBy?: string;
  /** Esc・背景のクリックで閉じるとき */
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function Dialog({ className = 'dlg', label, labelledBy, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 背景のクリックで閉じる。キーボードは、標準の Esc（close イベント）
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(e) => {
        // 背景（backdrop）のクリックは、ダイアログの外の座標になる（ダイアログの余白のクリックでは、閉じない）
        const box = e.currentTarget.getBoundingClientRect();
        const inside =
          e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
        if (!inside) e.currentTarget.close();
      }}
    >
      {children}
    </dialog>
  );
}

// 短い通知（トースト）。一定時間で消える。
import { useEffect } from 'react';
import { useApp, useAppStore } from '../../store/context';

export function Toast() {
  const store = useAppStore();
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => store.getState().dismissToast(toast.id), toast.ms);
    return () => clearTimeout(timer);
  }, [toast, store]);
  return (
    <div className="toast" role="status" aria-live="polite" hidden={!toast}>
      {toast?.message}
    </div>
  );
}

// 「最初からやり直す」：確認してから、回答をすべて消す。
import type { AppStore } from '../../store/state';

export async function confirmReset(store: AppStore): Promise<void> {
  const ok = await store.getState().confirm({
    title: '最初からやり直しますか？',
    lines: [
      'これまでの回答が、すべて消えます。必要なら、先に「途中保存して書き出す」で、回答ファイルを残してください。',
    ],
    okLabel: 'やり直す',
    danger: true,
  });
  if (ok) store.getState().reset();
}

// 共同回答：自分が触っている質問に、ほかの人の更新が届いたとき。上書きせず、知らせる（自分が送れば、自分の内容が残る）。
import type { QuestionId } from '../../../shared';
import { useApp, useAppStore } from '../../store/context';

export function RemoteNote({ qid }: { readonly qid: QuestionId }) {
  const store = useAppStore();
  const by = useApp((s) => s.room?.pending[qid]?.by);
  if (by === undefined) return null;
  return (
    <p className="q-remote" role="status">
      <span>{by || '匿名'}さんが更新しました</span>
      <button type="button" className="text-btn" onClick={() => store.getState().acceptRemote(qid)}>
        反映する
      </button>
    </p>
  );
}

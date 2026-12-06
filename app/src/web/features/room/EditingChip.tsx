// 共同回答：ほかの人が触っている質問の、見出しの横の印「◯◯さんが編集中」。
// 読み上げ（`role="status"`・polite）は、2 秒に 1 回までにして、うるさくしない（見た目は、すぐ変わる）。
import type { QuestionId } from '../../../shared';
import { useApp } from '../../store/context';
import { editorsLabel } from '../../store/derive';
import { useThrottled } from './use-throttled';

const ANNOUNCE_MS = 2000;

export function EditingChip({ qid }: { readonly qid: QuestionId }) {
  const label = useApp((s) => editorsLabel(s, qid));
  const announced = useThrottled(label, ANNOUNCE_MS);
  return (
    <>
      {label ? (
        <span className="tag editing" aria-hidden="true">
          {label}
        </span>
      ) : null}
      <span className="sr-only" role="status" aria-live="polite">
        {announced}
      </span>
    </>
  );
}

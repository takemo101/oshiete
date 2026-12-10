// 確認画面の上の、小さな要約（回答 n / m 問・未回答 k・必須の未回答 r）と、「未回答・途中だけ表示」の切り替え。
export interface ReviewCounts {
  readonly answered: number;
  readonly total: number;
  readonly unanswered: number;
  /** 必須の未回答（直せるときだけ数える） */
  readonly requiredMissing: number;
  /** 切り替えで隠している行 */
  readonly hidden: number;
}

export function ReviewSummary({
  counts,
  onlyOpen,
  onToggle,
}: {
  readonly counts: ReviewCounts;
  readonly onlyOpen: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <div className="rv-summary">
      <p className="rv-counts">
        <span>
          回答 <b>{counts.answered}</b> / {counts.total} 問
        </span>
        <span>未回答 {counts.unanswered}</span>
        {counts.requiredMissing > 0 ? (
          <span className="rv-count-req">必須の未回答 {counts.requiredMissing}</span>
        ) : null}
      </p>
      <button type="button" className="btn outline sm rv-toggle" aria-pressed={onlyOpen} onClick={onToggle}>
        未回答・途中だけ表示
      </button>
      {onlyOpen ? (
        <p className="rv-hidden" role="status">
          回答済みの {counts.hidden} 問を、隠しています
        </p>
      ) : null}
    </div>
  );
}

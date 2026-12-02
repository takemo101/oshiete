// 画像・図の右上に、いつも見える「拡大表示」ボタン（アイコン＋文字）。キーボードでも、Enter・Space で開ける。
interface ZoomButtonProps {
  /** 何を拡大するか（読み上げ用：「拡大表示：図」） */
  readonly subject: string;
  readonly onZoom: () => void;
}

export function ZoomButton({ subject, onZoom }: ZoomButtonProps) {
  return (
    <button
      type="button"
      className="md-zoom"
      aria-label={`拡大表示：${subject}`}
      title="拡大表示"
      onClick={(e) => {
        e.stopPropagation(); // 本文の側の「押したら開く」と、二重に開かない
        onZoom();
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
        <path
          d="M10 2h4v4M6 14H2v-4M14 2 9.5 6.5M2 14l4.5-4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>拡大表示</span>
    </button>
  );
}

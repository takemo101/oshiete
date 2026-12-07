// 画面で使う、小さな線のアイコン（インライン SVG。色は、親の `color`（currentColor）。外部のライブラリ・画像は使わない）。
// すべて装飾（`aria-hidden`）：意味は、ボタンの名前・読み上げ用の文字が担う。
import type { ReactNode } from 'react';
import type { AnswerStatus } from '../../../shared';

function Icon({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <svg
      className={className ? `ic ${className}` : 'ic'}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** 質問の一覧（行の並び） */
export const ListIcon = () => (
  <Icon>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth="3" />
  </Icon>
);

/** AI からのメッセージ（ベル） */
export const BellIcon = () => (
  <Icon>
    <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" />
    <path d="M10 19a2 2 0 0 0 4 0" />
  </Icon>
);

/** 外観：システム（自動）＝モニター・ライト＝太陽・ダーク＝月 */
export const MonitorIcon = () => (
  <Icon>
    <path d="M4 5h16v11H4zM9 20h6M12 16v4" />
  </Icon>
);
export const SunIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
  </Icon>
);
export const MoonIcon = () => (
  <Icon>
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />
  </Icon>
);

/** メニュー（点が 3 つ） */
export const MoreIcon = () => (
  <Icon>
    <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

export const ChevronDownIcon = () => (
  <Icon>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);

/** 一覧を畳む／開く（二重の山形） */
export const CollapseIcon = () => (
  <Icon>
    <path d="M12 17l-5-5 5-5M19 17l-5-5 5-5" />
  </Icon>
);
export const ExpandSideIcon = () => (
  <Icon>
    <path d="M5 7l5 5-5 5M12 7l5 5-5 5" />
  </Icon>
);

export const ArrowUpIcon = () => (
  <Icon>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Icon>
);
export const ArrowDownIcon = () => (
  <Icon>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </Icon>
);

export const LockIcon = () => (
  <Icon>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Icon>
);

/** 拡大（四隅へ広がる矢印） */
export const ExpandIcon = () => (
  <Icon>
    <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
  </Icon>
);

export const InfoIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 7.5h.01" />
  </Icon>
);
export const AlertIcon = () => (
  <Icon>
    <path d="M12 4l9 15.5H3z" />
    <path d="M12 10v4.5M12 17.5h.01" />
  </Icon>
);
export const TipIcon = () => (
  <Icon>
    <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />
  </Icon>
);

/** 状態ごとの、読み上げ・ツールチップ・確認画面の文字（印は、下の `StatusIcon`） */
export const STATUS_LABEL: Readonly<Record<AnswerStatus, string>> = {
  answered: '回答済み',
  partial: '途中',
  unknown: 'わからない',
  declined: '答えたくない',
  unanswered: '未回答',
  skipped: '対象外',
};

/** 質問の状態（回答済み＝塗りつぶしのチェック・途中＝半分・わからない＝？・答えたくない＝−・未回答＝細い丸・対象外＝点）。色は、親の `st-*` が決める */
export function StatusIcon({ status }: { readonly status: AnswerStatus }) {
  return (
    <svg
      className="ic ic-status"
      data-status={status}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {status === 'answered' ? (
        <>
          <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" />
          <path className="ic-tick" d="M7.5 12.5l3 3 6-6.5" strokeWidth="2" />
        </>
      ) : status === 'partial' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
        </>
      ) : status === 'unknown' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.2.9-1.2 1.7M12 16.8h.01" />
        </>
      ) : status === 'declined' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 12h7" />
        </>
      ) : status === 'skipped' ? (
        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      ) : (
        <circle cx="12" cy="12" r="9" />
      )}
    </svg>
  );
}

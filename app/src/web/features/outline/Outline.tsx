// 画面の左の「質問の一覧」：節ごとに、表示中の質問を、回答の状態つきで並べる。押すと、その質問へ飛ぶ。節の見出しで、節を畳める。
// 状態の判定は shared の `statusOf`・`problemOf`（`outline-rows.ts`）。コンポーネントは、定義の中をたどらず、渡された表示中の質問だけを描く。
import { useId, useLayoutEffect, useRef } from 'react';
import type { AnswerSheet, Progress, QuestionId } from '../../../shared';
import type { OutlineGroup, Screen } from '../../store/navigation';
import { ChevronDownIcon, CollapseIcon } from '../chrome/icons';
import { OutlineItem } from './OutlineItem';
import { outlineSections, revealWithin } from './outline-rows';

export interface OutlineProps {
  /** 表示中の質問（info を除く）を、節ごとに */
  readonly groups: readonly OutlineGroup[];
  readonly numbers: Readonly<Record<string, number>>;
  readonly sheet: AnswerSheet;
  /** いま見ている質問（強調する。畳んだ節の中でも、この行だけは出す） */
  readonly current: QuestionId | null;
  /** 「はじめに」「回答の確認」の強調に使う */
  readonly screen: Screen;
  /** あとから届いて、まだ開いていない質問（「新着」の印） */
  readonly fresh?: ReadonlySet<string>;
  readonly progress: Progress;
  /** 畳んだ節の id */
  readonly collapsed?: ReadonlySet<string>;
  readonly onToggleSection?: (sectionId: string) => void;
  /** 一覧そのものを畳む（細いレールへ）。広い画面の左の一覧にだけ、ボタンを出す */
  readonly onCollapse?: () => void;
  readonly collapseButton?: React.Ref<HTMLButtonElement>;
  readonly onJump: (id: QuestionId) => void;
  /** 「はじめに」へ。なければ、その行を出さない（AI が終えたあとは、はじめから答え直せない） */
  readonly onIntro?: () => void;
  readonly onReview: () => void;
}

const NO_SECTIONS: ReadonlySet<string> = new Set();

function FixedItem({
  label,
  current,
  onClick,
}: {
  readonly label: string;
  readonly current: boolean;
  readonly onClick: () => void;
}) {
  return (
    <ul className="ol-list ol-fixed-list">
      <li>
        <button
          type="button"
          className="ol-item ol-fixed"
          aria-current={current ? 'true' : undefined}
          onClick={onClick}
        >
          <span className="ol-mark" aria-hidden="true" />
          <span className="ol-t">{label}</span>
        </button>
      </li>
    </ul>
  );
}

export function Outline({
  groups,
  numbers,
  sheet,
  current,
  screen,
  fresh,
  progress,
  collapsed = NO_SECTIONS,
  onToggleSection,
  onCollapse,
  collapseButton,
  onJump,
  onIntro,
  onReview,
}: OutlineProps) {
  const nav = useRef<HTMLElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const listId = useId();
  const sections = outlineSections(groups, sheet);

  // いま見ている質問を、一覧の中で、見える位置へ（一覧の枠だけを動かす）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 見ている質問・畳みの変化が契機
  useLayoutEffect(() => {
    const frame = nav.current?.closest<HTMLElement>('.outline-side, dialog.drawer');
    const item = [...(nav.current?.querySelectorAll<HTMLElement>('[data-qid]') ?? [])].find(
      (el) => el.dataset.qid === current,
    );
    if (frame && item) revealWithin(frame, item, summary.current?.offsetHeight ?? 0);
  }, [current, collapsed]);

  return (
    <nav className="outline-nav" aria-label="質問の一覧" ref={nav}>
      <div className="ol-summary" ref={summary}>
        <div className="ol-summary-row">
          <span className="ol-count">
            回答 {progress.answered} / {progress.total} 問
          </span>
          {onCollapse ? (
            <button
              type="button"
              className="ol-collapse"
              aria-label="質問の一覧を畳む"
              title="一覧を畳む（細い表示にして、本文を広げます）"
              ref={collapseButton}
              onClick={onCollapse}
            >
              <CollapseIcon />
            </button>
          ) : null}
        </div>
        <div className="ol-summary-row ol-meta">
          {progress.requiredMissing > 0 ? (
            <span className="ol-missing">必須の未回答 {progress.requiredMissing} 問</span>
          ) : (
            <span className="ol-ok">必須はすべて回答済み</span>
          )}
          {progress.partial > 0 ? <span className="ol-partial">途中 {progress.partial} 問</span> : null}
        </div>
      </div>
      {onIntro ? <FixedItem label="はじめに" current={screen === 'intro'} onClick={onIntro} /> : null}
      {sections.map(({ group, rows, answered, requiredMissing }) => {
        const foldable = group.title !== '' || group.addedByAi;
        const folded = foldable && collapsed.has(group.sectionId);
        const bodyId = `${listId}-${group.sectionId}`;
        // 畳んだ節でも、いま見ている質問の行は、残す（いまの位置が分かる）
        const shown = folded ? rows.filter((r) => r.question.id === current) : rows;
        return (
          <section className="ol-group" key={group.sectionId} data-folded={folded ? '' : undefined}>
            {foldable ? (
              <h3 className="ol-sec">
                <button
                  type="button"
                  className="ol-sec-btn"
                  aria-expanded={!folded}
                  aria-controls={bodyId}
                  onClick={() => onToggleSection?.(group.sectionId)}
                >
                  <span className="ol-chev" aria-hidden="true">
                    <ChevronDownIcon />
                  </span>
                  <span className="ol-sec-t">{group.title}</span>
                  {group.addedByAi ? <span className="tag ai">AI からの追加</span> : null}
                  <span className="ol-sec-n">
                    <span className="sr-only">、回答済み </span>
                    {answered}/{rows.length}
                  </span>
                  {requiredMissing > 0 ? (
                    <span className="ol-sec-req" title={`必須の未回答 ${requiredMissing} 問`}>
                      <span className="sr-only">、必須の未回答 </span>
                      {requiredMissing}
                      <span className="sr-only"> 問</span>
                    </span>
                  ) : null}
                </button>
              </h3>
            ) : null}
            <ul className="ol-list" id={bodyId}>
              {shown.map(({ question, status, problem }) => (
                <OutlineItem
                  key={question.id}
                  question={question}
                  number={numbers[question.id] ?? 0}
                  status={status}
                  problem={problem}
                  current={current === question.id}
                  fresh={fresh?.has(question.id) === true}
                  onJump={onJump}
                />
              ))}
            </ul>
          </section>
        );
      })}
      <FixedItem label="回答の確認" current={screen === 'review'} onClick={onReview} />
    </nav>
  );
}

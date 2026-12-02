// 畳んだ「質問の一覧」：細いレール。「一覧を開く」ボタンと、質問ごとの状態の記号だけを縦に並べる（進み具合が、一目で分かる）。
// 押すと、その質問へ飛ぶ。マウスを置くと、題のツールチップ（`title`）。読み上げには、番号・題・状態を出す。
import { useLayoutEffect, useRef } from 'react';
import type { AnswerSheet, QuestionId } from '../../../shared';
import { plainText } from '../../markdown/render';
import type { OutlineGroup } from '../../store/navigation';
import { ExpandSideIcon, STATUS_LABEL, StatusIcon } from '../chrome/icons';
import { spokenStatus } from './OutlineItem';
import { outlineSections, revealWithin } from './outline-rows';

export interface OutlineRailProps {
  readonly groups: readonly OutlineGroup[];
  readonly numbers: Readonly<Record<string, number>>;
  readonly sheet: AnswerSheet;
  readonly current: QuestionId | null;
  readonly fresh?: ReadonlySet<string>;
  readonly onJump: (id: QuestionId) => void;
  readonly onOpen: () => void;
  readonly openButton?: React.Ref<HTMLButtonElement>;
}

export function OutlineRail({ groups, numbers, sheet, current, fresh, onJump, onOpen, openButton }: OutlineRailProps) {
  const list = useRef<HTMLDivElement>(null);
  const sections = outlineSections(groups, sheet);

  // 見ている質問を、レールの中で、見える位置へ
  useLayoutEffect(() => {
    const frame = list.current;
    const item = [...(frame?.querySelectorAll<HTMLElement>('[data-qid]') ?? [])].find(
      (el) => el.dataset.qid === current,
    );
    if (frame && item) revealWithin(frame, item);
  }, [current]);

  return (
    <div className="ol-rail">
      <button
        type="button"
        className="ol-rail-open"
        aria-label="一覧を開く"
        title="一覧を開く"
        ref={openButton}
        onClick={onOpen}
      >
        <ExpandSideIcon />
      </button>
      <div className="ol-rail-list" ref={list}>
        {sections.map(({ group, rows }) => (
          <ul className="ol-rail-group" key={group.sectionId} aria-label={group.title || undefined}>
            {rows.map(({ question, status, problem }) => {
              const title = plainText(question.title);
              return (
                <li key={question.id}>
                  <button
                    type="button"
                    className={`ol-rail-item st-${status}`}
                    aria-current={current === question.id ? 'true' : undefined}
                    data-qid={question.id}
                    title={`Q${numbers[question.id] ?? 0} ${title}（${
                      status === 'partial' && problem ? `${STATUS_LABEL[status]}：${problem}` : STATUS_LABEL[status]
                    }）`}
                    onClick={() => onJump(question.id)}
                  >
                    <span className="ol-mark" aria-hidden="true">
                      <StatusIcon status={status} />
                    </span>
                    <span className="sr-only">
                      {spokenStatus(status, problem, fresh?.has(question.id) === true)}Q{numbers[question.id] ?? 0}{' '}
                      {title}
                    </span>
                    {fresh?.has(question.id) ? <span className="ol-rail-new" aria-hidden="true" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
      </div>
    </div>
  );
}

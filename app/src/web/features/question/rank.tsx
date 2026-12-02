// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// 順位づけ：押した順に番号がつき、下の一覧で、↑ ↓ で入れ替え・✕ で外せる。
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { RankQuestion } from '../../../shared';
import { Md } from '../../markdown/Md';
import { ArrowDownIcon, ArrowUpIcon, CloseIcon } from '../chrome/icons';
import { titleIdOf } from './anchors';
import { stringsOf } from './answer-values';
import { arrowNavigation } from './arrow-nav';
import { KeyHint } from './choice-parts';
import { usePickShortcut } from './pick-shortcuts';
import type { QuestionViewProps } from './types';

const FLASH_MS = 2200;
type RowAction = 'up' | 'down' | 'x';

export function RankView({ question: q, answer, actions }: QuestionViewProps<RankQuestion>) {
  const top = q.top ?? q.options.length;
  const ids = new Set<string>(q.options.map((o) => o.id));
  const ranked = stringsOf(answer?.value).filter((id) => ids.has(id));
  const [flash, setFlash] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const refocus = useRef<{ id: string; action: RowAction } | null>(null);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  // 並べ替え・外したあと、同じ操作のボタンへ、カーソルを戻す
  useEffect(() => {
    const target = refocus.current;
    refocus.current = null;
    if (!target || !list.current) return;
    const buttons = Array.from(list.current.querySelectorAll<HTMLButtonElement>('button[data-act]')).filter(
      (b) => !b.disabled,
    );
    const same = buttons.find((b) => b.dataset.oid === target.id && b.dataset.act === target.action);
    const sameRow = buttons.find((b) => b.dataset.oid === target.id);
    (same ?? sameRow ?? buttons.at(-1))?.focus();
  });

  const save = (next: readonly string[]) => actions.setValue(next.length > 0 ? [...next] : undefined);
  const pick = (index: number) => {
    const option = q.options[index];
    if (!option) return;
    if (ranked.includes(option.id)) return save(ranked.filter((id) => id !== option.id));
    if (ranked.length >= top) return setFlash(true);
    save([...ranked, option.id]);
  };
  usePickShortcut(q.id, pick);

  const move = (id: string, delta: -1 | 1, action: RowAction) => {
    const from = ranked.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ranked.length) return;
    const next = [...ranked];
    const moved = next[from];
    const swapped = next[to];
    if (moved === undefined || swapped === undefined) return;
    next[from] = swapped;
    next[to] = moved;
    refocus.current = { id, action };
    save(next);
  };
  const remove = (id: string) => {
    refocus.current = { id, action: 'x' };
    save(ranked.filter((x) => x !== id));
  };

  const hint = flash
    ? `上位 ${top} 個までです。外したい項目の ✕ か、もう一度押してください`
    : ranked.length >= top
      ? `上位 ${top} 個を選びました。順番は、下の ↑ ↓ で入れ替えられます`
      : `大事だと思う順に、押してください（あと ${top - ranked.length} 個）。押した順に、番号がつきます`;
  const labelOf = (id: string) => q.options.find((o) => o.id === id)?.label ?? id;

  return (
    <div className="rank">
      <div className={`hint${flash ? ' warn' : ''}`} aria-live="polite">
        {hint}
      </div>
      <div
        className="choices cards rank-cards"
        role="group"
        aria-labelledby={titleIdOf(q.id)}
        onKeyDown={arrowNavigation('button.opt')}
      >
        {q.options.map((option, i) => {
          const n = ranked.indexOf(option.id);
          return (
            <div key={option.id} className={`opt-wrap${n >= 0 ? ' on' : ''}`}>
              <button
                type="button"
                className="opt"
                role="checkbox"
                aria-checked={n >= 0}
                data-oid={option.id}
                onClick={() => pick(i)}
              >
                <span className="rk" aria-hidden="true">
                  {n >= 0 ? n + 1 : ''}
                </span>
                <span className="opt-main">
                  <span className="opt-label">{option.label}</span>
                  {option.description ? <Md inline src={option.description} className="opt-desc" /> : null}
                </span>
                <KeyHint index={i} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="rank-box" hidden={ranked.length === 0}>
        <div className="rank-h">あなたの順位</div>
        <ol className="rank-list" aria-label="あなたの順位" ref={list}>
          {ranked.map((id, n) => (
            <li key={id} className="rl-item">
              <span className="rl-n">{n + 1}</span>
              <span className="rl-t">{labelOf(id)}</span>
              <span className="rl-ops">
                <RowButton
                  id={id}
                  action="up"
                  label={`「${labelOf(id)}」を上へ`}
                  icon={<ArrowUpIcon />}
                  disabled={n === 0}
                  onClick={() => move(id, -1, 'up')}
                />
                <RowButton
                  id={id}
                  action="down"
                  label={`「${labelOf(id)}」を下へ`}
                  icon={<ArrowDownIcon />}
                  disabled={n === ranked.length - 1}
                  onClick={() => move(id, 1, 'down')}
                />
                <RowButton
                  id={id}
                  action="x"
                  label={`「${labelOf(id)}」を外す`}
                  icon={<CloseIcon />}
                  onClick={() => remove(id)}
                />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function RowButton(props: {
  readonly id: string;
  readonly action: RowAction;
  readonly label: string;
  readonly icon: ReactNode;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="icon-btn"
      data-oid={props.id}
      data-act={props.action}
      aria-label={props.label}
      title={props.label.replace(/^「.*」/, '')}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.icon}
    </button>
  );
}

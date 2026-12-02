// compare（デザイン比較）：案のカードを並べ、プレビューを見比べて選ぶ。プレビューへのピン付きコメント・拡大ビューア・案ごとの意見・「別の案を見たい」。
// single の分岐にはしない（プレビュー・ピン・意見・別案の要求を持つ。docs/design-principles.md の 6）。契約は docs/design.md の「compare（デザイン比較）の契約」。
import { type RefObject, useEffect, useRef, useState } from 'react';
import type { CompareQuestion as CompareQuestionDefinition, Pin } from '../../../shared';
import { Md } from '../../markdown/Md';
import { titleIdOf } from '../question/anchors';
import { stringOf, stringsOf } from '../question/answer-values';
import { arrowNavigation } from '../question/arrow-nav';
import { usePickShortcut } from '../question/pick-shortcuts';
import type { QuestionViewProps } from '../question/types';
import '../../styles/compare.css';
import { isComposing, isTextual } from '../keys';
import { MoreAlternatives, SkeletonCard } from './MoreAlternatives';
import { OptionCard } from './OptionCard';
import { PinList } from './PinList';
import { PinBoardProvider, useCreatePinBoard, usePinBoard } from './pin-board';
import { Viewer, type ViewerTarget } from './Viewer';

const NO_PINS: readonly Pin[] = [];

/** 自動の列数：2・3 案は、その数。4 案以上は、2 列 */
const autoColumns = (count: number): number => (count <= 3 ? count : 2);

/** 「C」「Esc」：コメントモードの切り替え。複数の compare が同じページにあるときは、いま触っている質問（なければ、最初の質問）だけ */
function useModeShortcut(root: RefObject<HTMLElement | null>): void {
  const board = usePinBoard();
  const { mode, setMode } = board;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isComposing(e) || e.altKey || e.ctrlKey || e.metaKey || isTextual(e.target)) return;
      if (document.querySelector('dialog[open]')) return;
      const section = root.current?.closest('.q');
      const framed = e.target instanceof Element ? e.target.closest('.q[data-qid]') : null;
      const mine = framed ? framed === section : document.querySelector('.q.q-compare') === section;
      if (!mine) return;
      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setMode(!mode);
      } else if (e.key === 'Escape' && mode) {
        setMode(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [root, mode, setMode]);
}

function Recommendation({ question }: { readonly question: CompareQuestionDefinition }) {
  const labels = (question.recommended ?? []).flatMap((id) => question.options.find((o) => o.id === id)?.label ?? []);
  if (labels.length === 0) return null;
  return (
    <aside className="cmp-why" aria-label="おすすめ">
      <p className="cmp-why-h">
        <span className="rec-badge">★ おすすめ</span> {labels.join('、')}
      </p>
      {question.why ? <Md inline src={question.why} className="cmp-why-b" /> : null}
    </aside>
  );
}

function Body({ question, answer, actions, live }: QuestionViewProps<CompareQuestionDefinition>) {
  const board = usePinBoard();
  const root = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // 最初に出ていた案。あとから届いた案だけに、登場のアニメーションをつける
  const [known] = useState(() => new Set<string>(question.options.map((o) => o.id)));
  useModeShortcut(root);

  const one = stringOf(answer?.value);
  const chosen: ReadonlySet<string> = new Set(
    question.pick === 'multi' ? stringsOf(answer?.value) : one === undefined ? [] : [one],
  );
  const recommended = new Set<string>(question.recommended ?? []);
  const pick = (index: number) => {
    const option = question.options[index];
    if (!option) return;
    if (question.pick === 'one') {
      if (!chosen.has(option.id)) actions.setValue(option.id);
      return;
    }
    const next = new Set(chosen);
    if (!next.delete(option.id)) next.add(option.id);
    const ordered = question.options.map((o) => o.id).filter((id) => next.has(id)); // 案の並びの順にそろえる
    actions.setValue(ordered.length > 0 ? ordered : undefined);
  };
  usePickShortcut(question.id, pick);

  const waiting = live?.pendingMore?.question === question.id ? live.pendingMore.count : 0;
  const arrived = question.options.filter((o) => !known.has(o.id)).length;
  const columns = question.columns ?? autoColumns(question.options.length);
  const titleId = titleIdOf(question.id);

  const open = (target: ViewerTarget, trigger: HTMLElement) => {
    opener.current = trigger;
    setViewer(target);
  };
  const close = () => {
    board.settle(); // 書きかけのコメントを、失わない
    setViewer(null);
    opener.current?.focus({ preventScroll: true });
  };

  return (
    <div className="cmp" ref={root}>
      <Recommendation question={question} />
      <div className="cmp-bar">
        <button
          type="button"
          className="chip-btn cmp-mode"
          aria-pressed={board.mode}
          onClick={() => board.setMode(!board.mode)}
        >
          コメントを付ける <kbd className="cmp-kbd">C</kbd>
        </button>
        <span className="cmp-bar-hint">
          {board.mode
            ? 'プレビューを押すと、その位置に番号つきのコメント（ピン）を付けられます。Esc で終わります。'
            : '気になる場所に、コメントを付けられます。プレビューを押しても、案は選ばれません。'}
        </span>
        {board.notice ? (
          <span className="cmp-notice" role="status">
            {board.notice}
          </span>
        ) : null}
      </div>
      {/* ラジオ（1 つ選ぶ）かチェック（いくつでも）かで、役割が決まる。矢印キーは、ヘッダのボタンの間を移る */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 上記のとおり、役割（radiogroup／group）は、質問が決める */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: 上記のとおり */}
      <div
        className="cmp-grid"
        data-cols={columns}
        role={question.pick === 'one' ? 'radiogroup' : 'group'}
        aria-labelledby={titleId}
        onKeyDown={arrowNavigation('button.cmp-pick')}
      >
        {question.options.map((option, i) => (
          <OptionCard
            key={option.id}
            question={question}
            option={option}
            index={i}
            chosen={chosen.has(option.id)}
            recommended={recommended.has(option.id)}
            entering={!known.has(option.id)}
            note={answer?.notes?.[option.id] ?? ''}
            pinCount={board.pins.filter((p) => p.opt === option.id).length}
            onPick={() => pick(i)}
            onNote={(text) => actions.patch({ notes: { ...answer?.notes, [option.id]: text } })}
            onZoom={open}
          />
        ))}
        {Array.from({ length: waiting }, (_, i) => (
          // 数が決まっているだけの、中身のない枠
          // biome-ignore lint/suspicious/noArrayIndexKey: 上記のとおり
          <SkeletonCard key={i} />
        ))}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {waiting > 0 ? 'AI が別の案を作っています' : arrived > 0 ? `別の案が ${arrived} 件増えました` : ''}
      </p>
      <PinList root={root} titleId={`cmp-pins-${question.id}`} />
      {live && question.allowMore ? <MoreAlternatives question={question} live={live} /> : null}
      {viewer ? <Viewer target={viewer} onClose={close} /> : null}
    </div>
  );
}

export function CompareQuestion(props: QuestionViewProps<CompareQuestionDefinition>) {
  const board = useCreatePinBoard(props.question, props.answer?.pins ?? NO_PINS, props.actions);
  return (
    <PinBoardProvider board={board}>
      <Body {...props} />
    </PinBoardProvider>
  );
}

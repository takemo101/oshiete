// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックの並びは、中に画像・説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// biome-ignore-all lint/a11y/noAriaHiddenOnFocusable: `kbd`（数字キーの目印）は、フォーカスできない（誤検出）
// 段階（ボタン・星・スライダー）。ボタン・星は、押すと決まる（1 問ずつの画面では、自動で次へ）。スライダーは、動かして決める。
import type { ScaleQuestion } from '../../../shared';
import { titleIdOf } from './anchors';
import { arrowNavigation } from './arrow-nav';
import { KEY_HINT_MAX } from './choice-parts';
import { usePickShortcut } from './pick-shortcuts';
import type { QuestionViewProps } from './types';

const rangeOf = (q: ScaleQuestion): number[] =>
  Array.from({ length: Math.max(0, q.max - q.min + 1) }, (_, i) => q.min + i);

const currentOf = (answer: QuestionViewProps<ScaleQuestion>['answer']): number | null =>
  typeof answer?.value === 'number' && Number.isInteger(answer.value) ? answer.value : null;

function EndLabels({ q }: { readonly q: ScaleQuestion }) {
  if ((!q.minLabel && !q.maxLabel) || q.labels) return null;
  return (
    <div className="sc-ends">
      <span>{q.minLabel ?? ''}</span>
      <span>{q.maxLabel ?? ''}</span>
    </div>
  );
}

function labelFor(q: ScaleQuestion, value: number): string {
  if (q.labels) return `（${q.labels[value - q.min]}）`;
  if (value === q.max && q.maxLabel) return `（${q.maxLabel}）`;
  if (value === q.min && q.minLabel) return `（${q.minLabel}）`;
  return '';
}

function Slider({ question: q, answer, actions }: QuestionViewProps<ScaleQuestion>) {
  const current = currentOf(answer);
  const values = rangeOf(q);
  const middle = Math.round((q.min + q.max) / 2);
  const touch = (value: number) => {
    if (current !== value) actions.setValue(value);
  };
  usePickShortcut(q.id, (index) => {
    const value = values[index];
    if (value !== undefined) touch(value);
  });
  return (
    <div className="scale slider">
      <div className="sc-readout" aria-live="polite">
        {current === null
          ? '動かして選んでください'
          : `${current} / ${q.max}${q.labels ? `（${q.labels[current - q.min]}）` : ''}`}
      </div>
      <input
        type="range"
        className={`sc-range${current === null ? ' untouched' : ''}`}
        min={q.min}
        max={q.max}
        step={1}
        value={current ?? middle}
        aria-labelledby={titleIdOf(q.id)}
        aria-valuetext={current === null ? '未回答' : String(current)}
        onChange={(e) => touch(Number(e.target.value))}
        onPointerUp={(e) => touch(Number(e.currentTarget.value))}
      />
      <div className="sc-ticks">
        {values.map((v) => (
          <span key={v}>{v}</span>
        ))}
      </div>
      <EndLabels q={q} />
    </div>
  );
}

function Pickers({ question: q, answer, actions }: QuestionViewProps<ScaleQuestion>) {
  const current = currentOf(answer);
  const values = rangeOf(q);
  const stars = q.style === 'stars';
  usePickShortcut(q.id, (index) => {
    const value = values[index];
    if (value !== undefined) actions.setValue(value);
  });
  const readout = stars ? (
    <div className="sc-readout" aria-live="polite">
      {current === null ? '星を押して選んでください' : `${current} / ${q.max}${labelFor(q, current)}`}
    </div>
  ) : null;
  const cls = `sc-group ${stars ? 'stars' : 'btns'}${q.labels ? ' has-labels' : ''}`;
  return (
    <div className={`scale ${stars ? 'stars' : 'buttons'}`}>
      <div
        className={cls}
        role="radiogroup"
        aria-labelledby={titleIdOf(q.id)}
        style={stars ? undefined : { ['--n' as string]: values.length }}
        onKeyDown={arrowNavigation('button')}
      >
        {values.map((v, i) => {
          const on = stars ? current !== null && v <= current : current === v;
          return (
            <button
              key={v}
              type="button"
              className={`${stars ? 'star' : 'sc-btn'}${on ? ' on' : ''}`}
              role="radio"
              aria-checked={current === v}
              aria-label={`${v}${q.labels ? `：${q.labels[i]}` : ''}`}
              onClick={() => actions.setValue(v)}
            >
              {stars ? <span aria-hidden="true">★</span> : <span className="sc-n">{v}</span>}
              {!stars && q.labels ? <span className="sc-l">{q.labels[i]}</span> : null}
              {i < KEY_HINT_MAX ? (
                <kbd className="kb" aria-hidden="true">
                  {i + 1}
                </kbd>
              ) : null}
            </button>
          );
        })}
      </div>
      {readout}
      <EndLabels q={q} />
    </div>
  );
}

export function ScaleView(props: QuestionViewProps<ScaleQuestion>) {
  return props.question.style === 'slider' ? <Slider {...props} /> : <Pickers {...props} />;
}

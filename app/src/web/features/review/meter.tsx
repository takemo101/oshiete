// scale：段階の目盛り（選んだ段階を強調）。両端のラベルと、「4 / 5（満足）」の読みを添える。
import type { ViewOf } from './view-props';

export function MeterView({ view }: ViewOf<'meter'>) {
  const steps = Array.from({ length: view.max - view.min + 1 }, (_, i) => view.min + i);
  const reading = `${view.value} / ${view.max}${view.valueLabel ? `（${view.valueLabel}）` : ''}`;
  return (
    <div className="av-meter">
      <div className="av-meter-bar" role="img" aria-label={`段階：${reading}（${view.min}〜${view.max}）`}>
        {steps.map((n) => (
          <span
            key={n}
            className="av-step"
            data-state={n === view.value ? 'chosen' : n < view.value ? 'below' : 'above'}
            aria-hidden="true"
          >
            {n}
          </span>
        ))}
      </div>
      {view.minLabel || view.maxLabel ? (
        <div className="av-meter-ends" aria-hidden="true">
          <span>{view.minLabel}</span>
          <span>{view.maxLabel}</span>
        </div>
      ) : null}
      <div className="av-meter-read">{reading}</div>
    </div>
  );
}

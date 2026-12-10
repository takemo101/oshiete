// allocate：横の積み上げバーと、項目ごとの行（色・数値・細いバー）。0 の項目は薄く。合計を添える。色は、番号（swatch）で決まる（app.css）。
import type { ViewOf } from './view-props';

const percent = (ratio: number): string => `${Math.round(ratio * 10_000) / 100}%`;

export function SharesView({ view }: ViewOf<'shares'>) {
  const spoken = `${view.items
    .filter((i) => i.value > 0)
    .map((i) => `${i.label} ${i.value}${view.unit}`)
    .join('、')}（合計 ${view.sum}${view.unit}）`;
  const off = view.sum !== view.total;
  return (
    <div className="av-shares">
      <div className="av-stack" role="img" aria-label={spoken}>
        {view.items
          .filter((i) => i.value > 0)
          .map((i) => (
            <i key={i.label} className={`sw-${i.swatch}`} style={{ width: percent(i.ratio) }} />
          ))}
      </div>
      <ul className="av-share-rows">
        {view.items.map((i) => (
          <li key={i.label} className="av-share" data-zero={i.value === 0 ? '' : undefined}>
            <span className={`av-dot sw-${i.swatch}`} aria-hidden="true" />
            <span className="av-share-label">{i.label}</span>
            <span className="av-share-value">
              {i.value}
              {view.unit}
            </span>
            <span className="av-share-bar" aria-hidden="true">
              <i className={`sw-${i.swatch}`} style={{ width: percent(i.ratio) }} />
            </span>
          </li>
        ))}
      </ul>
      <p className="av-total" data-off={off ? '' : undefined}>
        合計 {view.sum}
        {view.unit}
        {off ? `（目標は ${view.total}${view.unit}）` : ''}
      </p>
    </div>
  );
}

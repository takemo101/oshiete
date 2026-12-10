// rank：順位のバッジつきの縦のリスト。順位をつけなかった項目は、薄く 1 行（回答ファイルと同じ意味）。
import type { ViewOf } from './view-props';

export function RankingView({ view }: ViewOf<'ranking'>) {
  return (
    <div className="av-rank">
      <ol className="av-ranked">
        {view.ranked.map((label, i) => (
          <li key={label}>
            <span className="av-badge" role="img" aria-label={`${i + 1} 位`}>
              {i + 1}
            </span>
            <span>{label}</span>
          </li>
        ))}
      </ol>
      {view.rest.length > 0 ? <p className="av-rest">順位なし：{view.rest.join('、')}</p> : null}
    </div>
  );
}

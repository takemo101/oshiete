// list：番号つきのリスト（番号は、小さな丸）。
import type { ViewOf } from './view-props';

export function ListView({ view }: ViewOf<'list'>) {
  return (
    <ol className="av-list">
      {view.items.map((item, i) => (
        // 同じ文字が続けて書かれても、別の項目：位置が、見分けになる
        // biome-ignore lint/suspicious/noArrayIndexKey: 並びの固定した、書かれた項目
        <li key={i}>
          <span className="av-num" role="img" aria-label={`${i + 1} 番目`}>
            {i + 1}
          </span>
          <span className="av-list-text">{item}</span>
        </li>
      ))}
    </ol>
  );
}

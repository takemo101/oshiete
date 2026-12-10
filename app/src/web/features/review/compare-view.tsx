// compare：選んだ案（チップ）・案ごとの意見（案の名前つきの引用）・ピン（場所と本文の一覧）。件数だけには、しない。
import { QuoteBlock } from './quote';
import type { ViewOf } from './view-props';

export function CompareView({ view }: ViewOf<'compare'>) {
  return (
    <div className="av-compare">
      {view.chosen.length > 0 ? (
        <ul className="av-chips" aria-label="選んだ案">
          {view.chosen.map((label) => (
            <li key={label} className="av-chip">
              {label}
            </li>
          ))}
        </ul>
      ) : null}
      {view.opinions.length > 0 ? (
        <section className="av-sub" aria-label="案ごとの意見">
          <h4 className="av-label">案ごとの意見</h4>
          <ul className="av-opinions">
            {view.opinions.map((o) => (
              <li key={o.option}>
                <QuoteBlock text={o.text} label={o.option} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {view.pins.length > 0 ? (
        <section className="av-sub" aria-label="ピン付きコメント">
          <h4 className="av-label">ピン付きコメント（{view.pins.length} 件）</h4>
          <ol className="av-pins">
            {view.pins.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 同じ位置・同じ文のピンも、別のピン
              <li key={i}>
                <span className="av-pin-where">{p.where}</span>
                <span className="av-pin-text">{p.text}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}

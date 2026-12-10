// number・date：1 つの値（数字は、桁をそろえて大きめに）。
import type { ViewOf } from './view-props';

export function ScalarView({ view }: ViewOf<'scalar'>) {
  return (
    <p className="av-scalar">
      <span className="av-scalar-text">{view.text}</span>
      {view.unit ? <span className="av-unit">{view.unit}</span> : null}
    </p>
  );
}

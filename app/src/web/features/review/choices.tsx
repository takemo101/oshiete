// single・multi・yesno：選んだ選択肢のチップ。色だけに頼らない（yesno は、印と文字も出す）。
import { CheckIcon, CloseIcon } from '../chrome/icons';
import { QuoteBlock } from './quote';
import type { ViewOf } from './view-props';

export function ChipsView({ view }: ViewOf<'chips'>) {
  return (
    <div className="av-choice">
      <ul className="av-chips" aria-label={view.multiple ? `選んだもの（${view.items.length} 件）` : '選んだもの'}>
        {view.items.map((chip) => (
          <li key={chip.label} className="av-chip" data-other={chip.other ? '' : undefined}>
            {chip.label}
          </li>
        ))}
        {view.multiple ? <li className="av-count">{view.items.length} 件</li> : null}
      </ul>
      {view.other ? <QuoteBlock text={view.other} label="その他の内容" /> : null}
    </div>
  );
}

export function BoolView({ view }: ViewOf<'bool'>) {
  return (
    <span className="av-chip av-bool" data-tone={view.tone}>
      {view.value ? <CheckIcon /> : <CloseIcon />}
      {view.label}
    </span>
  );
}

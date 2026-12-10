// 書かれた文字の引用ブロック（自由記述・「その他」の内容・補足）。Markdown は解釈せず、書かれたとおりの文字で出す（React のテキスト）。
// 長いもの（6 行を超える・長すぎる）は、折りたたむ。
import { useId, useState } from 'react';

const COLLAPSE_LINES = 6;
const COLLAPSE_CHARS = 300;

export const isLongText = (text: string): boolean =>
  text.split('\n').length > COLLAPSE_LINES || text.length > COLLAPSE_CHARS;

export function QuoteBlock({ text, label }: { readonly text: string; readonly label?: string }) {
  const id = useId();
  const long = isLongText(text);
  const [open, setOpen] = useState(false);
  const folded = long && !open;
  return (
    <figure className="av-quote">
      {label ? <figcaption className="av-label">{label}</figcaption> : null}
      <blockquote id={id} className="av-quote-text" data-folded={folded ? '' : undefined}>
        {text}
      </blockquote>
      {long ? (
        <button
          type="button"
          className="link-btn av-fold"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {open ? 'たたむ' : '続きを読む'}
        </button>
      ) : null}
    </figure>
  );
}

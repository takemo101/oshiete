// biome-ignore-all lint/a11y/noAriaHiddenOnFocusable: `kbd`（数字キーの目印）は、フォーカスできない（誤検出）
// 選択肢のカードの部品（single・multi・yesno・rank が共有する見た目：ラジオ／チェックの印・おすすめ・画像・メリット／デメリット・「その他」の入力）。
import { useEffect, useRef } from 'react';
import type { Option } from '../../../shared';
import { Md } from '../../markdown/Md';
import { isSafeImageSrc } from '../../markdown/render';
import { blankIsEmpty, useDraft } from './use-draft';

export const KEY_HINT_MAX = 9;

export const hasSafeImage = (o: Option): o is Option & { readonly image: string } =>
  o.image !== undefined && isSafeImageSrc(o.image);

export function OptionLabel({ option, recommended }: { readonly option: Option; readonly recommended: boolean }) {
  return (
    <span className="opt-main">
      {hasSafeImage(option) ? <img className="opt-img" src={option.image} alt="" loading="lazy" /> : null}
      <span className="opt-label">
        {option.label}
        {recommended ? <span className="rec-badge">★ おすすめ</span> : null}
      </span>
      {option.description ? <Md inline src={option.description} className="opt-desc" /> : null}
    </span>
  );
}

export function KeyHint({ index }: { readonly index: number }) {
  return index < KEY_HINT_MAX ? (
    <kbd className="kb" aria-hidden="true">
      {index + 1}
    </kbd>
  ) : null;
}

export function ProsCons({ option }: { readonly option: Option }) {
  const pros = option.pros ?? [];
  const cons = option.cons ?? [];
  if (pros.length === 0 && cons.length === 0) return null;
  const column = (items: readonly string[], cls: string, title: string) =>
    items.length > 0 ? (
      <div className={`pc-col ${cls}`}>
        <div className="pc-h">{title}</div>
        <ul>
          {items.map((text) => (
            <Md key={text} inline as="li" src={text} />
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <details className="opt-pc">
      <summary>メリット・デメリットを見る</summary>
      <div className="pc-cols">
        {column(pros, 'pros', 'メリット')}
        {column(cons, 'cons', 'デメリット')}
      </div>
    </details>
  );
}

export function WhyRecommended({ why }: { readonly why: string }) {
  return (
    <div className="opt-why">
      <b>おすすめの理由：</b>
      <Md inline src={why} />
    </div>
  );
}

/** 「その他」の自由記述。選んだ直後（`focusOnMount`）は、すぐ書けるように、カーソルを置く */
export function OtherInput({
  label,
  text,
  onText,
  focusOnMount,
}: {
  readonly label: string;
  readonly text: string;
  readonly onText: (text: string) => void;
  readonly focusOnMount: boolean;
}) {
  const [draft, setDraft] = useDraft(text, blankIsEmpty);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusOnMount) input.current?.focus();
  }, [focusOnMount]);
  return (
    <input
      ref={input}
      type="text"
      className="txt other-in"
      placeholder="内容を入力してください"
      aria-label={`${label}の内容`}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        onText(e.target.value);
      }}
    />
  );
}

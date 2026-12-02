// biome-ignore-all lint/a11y/useSemanticElements: ラジオ・チェックは、中に説明を入れられる `button` ＋ ARIA の役割（role）で作る（標準の input では、見た目を作れない）
// 案のカード：ヘッダ（選ぶ）・プレビュー・補足（aside）・メリット／デメリット・フッター（意見・ピン）。
// 選ぶのは、ヘッダだけ（プレビューを押しても、選ばれない：拡大・ピンのため）。
import type { CompareQuestion, Option, PreviewBlock } from '../../../shared';
import { pinWhere } from '../../../shared';
import { Md } from '../../markdown/Md';
import { KeyHint } from '../question/choice-parts';
import { BlockBody, isZoomable } from './BlockBody';
import { OptionFooter } from './OptionFooter';
import { PinFrame } from './PinFrame';
import type { ViewerTarget } from './Viewer';

export type ZoomHandler = (target: ViewerTarget, trigger: HTMLElement) => void;

function Preview({
  question,
  option,
  index,
  block,
  onZoom,
}: {
  readonly question: CompareQuestion;
  readonly option: Option;
  readonly index: number;
  readonly block: PreviewBlock;
  readonly onZoom: ZoomHandler;
}) {
  const spot = { opt: option.id, block: index };
  const label = pinWhere(question, spot);
  return (
    <figure className="cmp-preview" data-type={block.type}>
      <PinFrame
        spot={spot}
        surface="card"
        label={label}
        onZoom={isZoomable(block) ? (size, trigger) => onZoom({ spot, size }, trigger) : undefined}
      >
        <BlockBody block={block} title={label} />
      </PinFrame>
      {block.type === 'image' && block.caption ? <figcaption className="cmp-cap">{block.caption}</figcaption> : null}
    </figure>
  );
}

function ProsCons({ option }: { readonly option: Option }) {
  const pros = option.pros ?? [];
  const cons = option.cons ?? [];
  if (pros.length === 0 && cons.length === 0) return null;
  const column = (items: readonly string[], kind: 'pros' | 'cons', title: string, mark: string) =>
    items.length > 0 ? (
      <div className={`cmp-pc-col ${kind}`}>
        <div className="cmp-pc-h">{title}</div>
        <ul>
          {items.map((text) => (
            <li key={text} data-mark={mark}>
              <Md inline src={text} />
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <div className="cmp-pc">
      {column(pros, 'pros', 'メリット', '＋')}
      {column(cons, 'cons', 'デメリット', '－')}
    </div>
  );
}

export interface OptionCardProps {
  readonly question: CompareQuestion;
  readonly option: Option;
  /** 何番目の案か（数字キーの番号） */
  readonly index: number;
  readonly chosen: boolean;
  readonly recommended: boolean;
  /** あとから届いた案：登場のアニメーションをつける */
  readonly entering: boolean;
  readonly note: string;
  readonly pinCount: number;
  readonly onPick: () => void;
  readonly onNote: (text: string) => void;
  readonly onZoom: ZoomHandler;
}

export function OptionCard(props: OptionCardProps) {
  const { question, option, index, chosen, recommended } = props;
  const cls = ['cmp-card', chosen ? 'is-on' : '', recommended ? 'is-rec' : '', props.entering ? 'is-entering' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <article className={cls} data-oid={option.id}>
      {/* ラジオ（1 つ選ぶ）かチェック（いくつでも）かで、役割が決まる */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: 上記のとおり、役割は、質問が決める（どちらも aria-checked を持つ） */}
      <button
        type="button"
        className="cmp-pick"
        role={question.pick === 'one' ? 'radio' : 'checkbox'}
        aria-checked={chosen}
        data-oid={option.id}
        onClick={props.onPick}
      >
        <span className="mk" aria-hidden="true" />
        <span className="cmp-head-main">
          <span className="cmp-label">
            {option.label}
            {recommended ? <span className="rec-badge">★ おすすめ</span> : null}
            {chosen ? <span className="cmp-chosen">✓ 選択中</span> : null}
          </span>
          {option.description ? <Md inline src={option.description} className="cmp-desc" /> : null}
        </span>
        <KeyHint index={index} />
      </button>
      <div className="cmp-previews">
        {(option.preview ?? []).map((block, i) => (
          // ブロックには ID がなく、順番が、ピンの `block`（添字）そのもの
          // biome-ignore lint/suspicious/noArrayIndexKey: 上記のとおり、添字が、ブロックの同一性
          <Preview key={i} question={question} option={option} index={i} block={block} onZoom={props.onZoom} />
        ))}
      </div>
      {option.aside ? <Md src={option.aside} className="cmp-aside" /> : null}
      <ProsCons option={option} />
      <OptionFooter
        questionId={question.id}
        option={option}
        note={props.note}
        pinCount={props.pinCount}
        onNote={props.onNote}
      />
    </article>
  );
}

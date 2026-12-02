// プレビューのブロック 1 つの中身：画像・モックアップ（html）・図（mermaid）・コード・説明（markdown）。
import { useMemo, useState } from 'react';
import { assertNever, type PreviewBlock } from '../../../shared';
import { Md } from '../../markdown/Md';
import { isSafeImageSrc } from '../../markdown/render';
import { Diagram } from './Diagram';
import { htmlDocument, htmlHeightOf } from './html-frame';

/** 拡大ビューアで見られるブロック（画像・モックアップ・図） */
export const isZoomable = (block: PreviewBlock): boolean =>
  block.type === 'image' || block.type === 'html' || block.type === 'mermaid';

type Loading = 'loading' | 'loaded' | 'failed';

function ImageBody({ block }: { readonly block: Extract<PreviewBlock, { type: 'image' }> }) {
  const [state, setState] = useState<Loading>('loading');
  if (!isSafeImageSrc(block.src) || state === 'failed') {
    return <p className="cmp-fail">画像を表示できません。</p>;
  }
  return (
    <div className="cmp-image" data-state={state}>
      <img
        className="cmp-img"
        src={block.src}
        alt={block.alt || block.caption || ''}
        loading="lazy"
        draggable={false}
        onLoad={() => setState('loaded')}
        onError={() => setState('failed')}
      />
    </div>
  );
}

/** AI が書いた HTML は、`sandbox=""` の iframe に入れる（スクリプトは、動かない）。html-frame.ts を、見ること */
function HtmlBody({
  block,
  title,
  fill,
}: {
  readonly block: Extract<PreviewBlock, { type: 'html' }>;
  readonly title: string;
  readonly fill: boolean;
}) {
  const doc = useMemo(() => htmlDocument(block.content), [block.content]);
  return (
    <iframe
      className="cmp-iframe"
      title={title}
      sandbox=""
      srcDoc={doc}
      referrerPolicy="no-referrer"
      style={fill ? undefined : { height: htmlHeightOf(block.height) }}
    />
  );
}

export function BlockBody({
  block,
  title,
  fill = false,
}: {
  readonly block: PreviewBlock;
  /** 枠の名前（iframe の題） */
  readonly title: string;
  /** 拡大ビューア：枠いっぱいに広げる */
  readonly fill?: boolean;
}) {
  switch (block.type) {
    case 'image':
      return <ImageBody block={block} />;
    case 'html':
      return <HtmlBody block={block} title={title} fill={fill} />;
    case 'mermaid':
      return <Diagram source={block.content} />;
    case 'code':
      return (
        <div className="cmp-code">
          {block.lang ? <span className="cmp-lang">{block.lang}</span> : null}
          <pre className="cmp-pre">
            <code>{block.code}</code>
          </pre>
        </div>
      );
    case 'markdown':
      return <Md src={block.content} className="cmp-md" />;
    default:
      return assertNever(block);
  }
}

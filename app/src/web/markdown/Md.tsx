// `<Md src="…" />`：Markdown を描く（ブロック）。`inline` で、インラインだけ（質問文・選択肢の説明）。
// 画像は、真ん中に置き、右上の「拡大表示」ボタン（`ZoomButton`）か、画像を押して、拡大する。```mermaid は `MermaidView`・```drawio は `DrawioView`（React）が、プレースホルダの中に出る。
import {
  type ElementType,
  type HTMLAttributes,
  type MouseEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { DrawioView } from './drawio/DrawioView';
import { MermaidView } from './MermaidView';
import { renderMarkdown } from './render';
import { ZoomButton } from './ZoomButton';
import { noteDown, opensZoom } from './zoom-gesture';
import { useZoom } from './zoom-store';

interface MdProps extends Omit<HTMLAttributes<HTMLElement>, 'children' | 'dangerouslySetInnerHTML'> {
  readonly src: string | null | undefined;
  readonly inline?: boolean;
  /** 既定は、ブロックなら div・インラインなら span */
  readonly as?: ElementType;
}

/** 拡大できる画像（リンクの中の画像は、リンクを開く操作なので、除く） */
const zoomableImage = (el: Element | null): HTMLImageElement | null =>
  el instanceof HTMLImageElement && el.classList.contains('md-img') && !el.closest('a') ? el : null;

const imageOf = (target: EventTarget): HTMLImageElement | null =>
  target instanceof Element ? zoomableImage(target.closest('img')) : null;

export function Md({ src, inline = false, as, className, ...rest }: MdProps) {
  const html = useMemo(() => renderMarkdown(src, { inline }), [src, inline]);
  const host = useRef<HTMLElement>(null);
  const [slots, setSlots] = useState<readonly HTMLElement[]>([]);
  const openZoom = useZoom((s) => s.open);

  // html の中の、図（mermaid・draw.io）のプレースホルダと、画像の「拡大表示」ボタンの置き場を集めて、React の部品を、その中に出す
  // biome-ignore lint/correctness/useExhaustiveDependencies: html が変わると、DOM が作り直される
  useLayoutEffect(() => {
    setSlots(Array.from(host.current?.querySelectorAll<HTMLElement>('.md-diagram, .md-fig-slot') ?? []));
  }, [html]);

  const zoomImage = (img: HTMLImageElement) =>
    openZoom({ kind: 'image', src: img.currentSrc || img.src, alt: img.alt });
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const img = imageOf(e.target);
    if (img && opensZoom(e.nativeEvent)) zoomImage(img);
  };

  if (!html) return null;
  const Tag: ElementType = as ?? (inline ? 'span' : 'div');
  return (
    <>
      <Tag
        {...rest}
        ref={host}
        className={[inline ? '' : 'md', className].filter(Boolean).join(' ') || undefined}
        onPointerDown={noteDown}
        onClick={onClick}
        // renderMarkdown が、DOMPurify を通した、許可したタグだけの HTML
        // biome-ignore lint/security/noDangerouslySetInnerHtml: 上記のとおり
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {slots.map((slot, i) => {
        const key = `${i}:${slot.dataset.src ?? slot.previousElementSibling?.getAttribute('src') ?? ''}`;
        if (slot.classList.contains('md-diagram-drawio')) {
          return createPortal(<DrawioView source={slot.dataset.src ?? ''} />, slot, key);
        }
        if (slot.classList.contains('md-diagram')) {
          return createPortal(<MermaidView source={slot.dataset.src ?? ''} />, slot, key);
        }
        const img = zoomableImage(slot.previousElementSibling);
        return img ? createPortal(<ZoomButton subject={img.alt} onZoom={() => zoomImage(img)} />, slot, key) : null;
      })}
    </>
  );
}

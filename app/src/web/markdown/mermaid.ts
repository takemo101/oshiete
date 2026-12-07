// mermaid（図）の読み込みと描画。
// - オフライン HTML：`__MERMAID__` が、`window.mermaid` を用意する（定義が、図を使うときだけ）。
// - AI モード：`window.mermaid` が無ければ、サーバーの `/vendor/mermaid.min.js` を、必要になったときに読む。
// ライブラリが無い・図の記述が誤り、は、想定内の失敗（Result）。呼び出し側が、元の記述を見せる。
import { useEffect, useState } from 'react';
import { browserTheme } from '../../appearance/browser';
import { type Appearance, fail, ok, type Result } from '../../shared';
import { useAppearance } from '../appearance';

interface MermaidLib {
  initialize(config: Record<string, unknown>): void;
  render(id: string, source: string): Promise<{ readonly svg: string }>;
}

export type DiagramFailure = 'unavailable' | 'invalid';
export type DiagramResult = Result<string, DiagramFailure>;

const isMermaidLib = (x: unknown): x is MermaidLib =>
  typeof x === 'object' &&
  x !== null &&
  'render' in x &&
  typeof x.render === 'function' &&
  'initialize' in x &&
  typeof x.initialize === 'function';

let vendorUrl: string | null = null;
let loading: Promise<MermaidLib | null> | null = null;
/** `initialize` した、ライブラリと外観（外観が変わったら、初期化し直す） */
let initializedFor: { readonly lib: MermaidLib; readonly appearance: Appearance } | null = null;
let sequence = 0;
let queue: Promise<unknown> = Promise.resolve();

/** AI モード：サーバーが配る mermaid の URL を教える（オフラインでは呼ばない） */
export function serveMermaidFrom(url: string): void {
  vendorUrl = url;
}

const embedded = (): MermaidLib | null => {
  const lib: unknown = Reflect.get(globalThis, 'mermaid');
  return isMermaidLib(lib) ? lib : null;
};

function loadFromServer(url: string): Promise<MermaidLib | null> {
  loading ??= new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve(embedded());
    script.onerror = () => resolve(null);
    document.head.append(script);
  });
  return loading;
}

const library = async (): Promise<MermaidLib | null> => embedded() ?? (vendorUrl ? loadFromServer(vendorUrl) : null);

async function draw(source: string): Promise<DiagramResult> {
  const lib = await library();
  if (!lib) return fail('unavailable');
  const id = `mmd${++sequence}`;
  try {
    const appearance = browserTheme().appearance();
    if (initializedFor?.lib !== lib || initializedFor.appearance !== appearance) {
      lib.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: appearance === 'dark' ? 'dark' : 'default',
        fontFamily: 'inherit',
      });
      initializedFor = { lib, appearance };
    }
    const { svg } = await lib.render(id, source);
    return ok(svg);
  } catch (cause) {
    console.warn('oshiete: 図を描けませんでした', cause); // 記述の誤り（想定内）。画面は元の記述を見せる
    return fail('invalid');
  } finally {
    // mermaid が、失敗のときに残す一時の要素を片づける
    for (const el of document.querySelectorAll(`#d${id}, #${id}`)) el.remove();
  }
}

/** 図を描く。同時に 1 つずつ（mermaid は、並列の描画を想定していない） */
export function drawDiagram(source: string): Promise<DiagramResult> {
  const job = queue.then(() => draw(source));
  queue = job;
  return job;
}

export type Drawing =
  | { readonly status: 'pending' }
  | { readonly status: 'done'; readonly svg: string }
  | { readonly status: 'failed' };

/** 図を描いて、描画の状態を返す（`source`・外観が変われば、描き直す） */
export function useDiagram(source: string): Drawing {
  const [drawing, setDrawing] = useState<Drawing>({ status: 'pending' });
  const appearance = useAppearance();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 外観が変わったら描き直す（`draw` が、いまの外観を読む）
  useEffect(() => {
    let current = true;
    setDrawing({ status: 'pending' });
    void drawDiagram(source).then((result) => {
      if (current) setDrawing(result.ok ? { status: 'done', svg: result.value } : { status: 'failed' });
    });
    return () => {
      current = false;
    };
  }, [source, appearance]);
  return drawing;
}

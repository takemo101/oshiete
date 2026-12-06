// DOM を組み立てる最小の道具。文字は、必ず `Text` ノード（`textContent` 相当）にする。`innerHTML` は使わない。
// 属性の名前は、固定の文字列だけ（`on*`・`style`・`srcdoc` は、データから作れないように断る）。
import { invariant } from '../shared/result';

export type Child = Node | string | false | null | undefined;
export type Attrs = Readonly<Record<string, string | true | undefined>>;

const FORBIDDEN_ATTRIBUTE = /^(on|style$|srcdoc$)/i;

export function append(parent: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (child === false || child === null || child === undefined) continue;
    parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: readonly Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    invariant(!FORBIDDEN_ATTRIBUTE.test(name), `この属性は、付けられません: ${name}`);
    if (value !== undefined) node.setAttribute(name, value === true ? '' : value);
  }
  append(node, children);
  return node;
}

/** イベントの購読（付けたノードを返す） */
export function on<T extends HTMLElement, K extends keyof HTMLElementEventMap>(
  node: T,
  type: K,
  handler: (event: HTMLElementEventMap[K]) => void,
): T {
  node.addEventListener(type, handler);
  return node;
}

// 管理画面のテストの道具：作り物の `fetch`（呼び出しを記録して、決めた応答を返す）と、画面を立ち上げる関数。
import { type AdminApp, mountAdmin } from '../../src/host-admin/app';

export interface Call {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

export interface Reply {
  readonly status: number;
  readonly body: unknown;
}

export type Handler = (call: Call) => Reply | undefined;

export const json = (body: unknown, status = 200): Reply => ({ status, body });

/** `handlers` を順に試して、最初に返したものを応答にする。どれも返さなければ、404 */
export function fakeFetch(...handlers: readonly Handler[]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (init?.headers !== undefined) for (const [k, v] of Object.entries(init.headers)) headers[k] = String(v);
    const call: Call = {
      method: init?.method ?? 'GET',
      path: String(input),
      headers,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    // ヘッダーの名前（`whoami`）は、画面の操作ではないので、`calls` に数えない。決めた応答がなければ、Basic の管理者
    const isWhoami = call.path === '/api/admin/whoami';
    if (!isWhoami) calls.push(call);
    const reply =
      handlers.map((h) => h(call)).find((r) => r !== undefined) ??
      (isWhoami ? json({ auth: 'basic', user: 'admin' }) : json({ ok: false, error: '未定義の経路' }, 404));
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetch: impl, calls };
}

export const route =
  (method: string, path: string, reply: Reply | ((call: Call) => Reply)): Handler =>
  (call) =>
    call.method === method && call.path === path ? (typeof reply === 'function' ? reply(call) : reply) : undefined;

/** jsdom に無い <dialog> の showModal・close を、最小で補う（背景の不活性・フォーカスの閉じ込めは、実ブラウザの仕事） */
function installDialog(): void {
  const dialog = HTMLDialogElement.prototype;
  dialog.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  dialog.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

export interface Mounted {
  readonly app: AdminApp;
  readonly root: HTMLElement;
  readonly copied: string[];
  /** 「ファイルとして保存」で渡された、ファイル名と中身 */
  readonly saved: { readonly filename: string; readonly text: string }[];
}

/** 画面を立ち上げる（最初のハッシュを決めて、描き終わるまで待つ） */
export async function mount(fetch: typeof globalThis.fetch, hash = '#/', copyOk = true): Promise<Mounted> {
  installDialog();
  document.body.replaceChildren();
  window.history.replaceState(null, '', hash);
  const root = document.createElement('div');
  document.body.append(root);
  const copied: string[] = [];
  const saved: { filename: string; text: string }[] = [];
  const app = mountAdmin(root, {
    fetch,
    copyText: async (text) => {
      if (copyOk) copied.push(text);
      return copyOk;
    },
    saveText: (filename, text) => void saved.push({ filename, text }),
    window,
  });
  await app.ready();
  return { app, root, copied, saved };
}

/** ハッシュを変えて、移った先が描き終わるまで待つ */
export async function goto(app: AdminApp, hash: string): Promise<void> {
  const changed = new Promise<void>((resolve) =>
    window.addEventListener('hashchange', () => resolve(), { once: true }),
  );
  window.location.hash = hash;
  await changed;
  await app.ready();
}

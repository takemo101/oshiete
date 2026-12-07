// MCP クライアントの接続の設定の例（Claude Code・Cursor・Codex）。キーが渡されたときだけ、キー入りの文にする（作った直後の 1 回だけ）。
// それ以外は、`<キー>` の置き場所の印。
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';

export const KEY_PLACEHOLDER = '<キー>';

export interface Example {
  readonly title: string;
  /** どこに書くか */
  readonly where: string;
  readonly text: string;
}

export function exampleTexts(url: string, key: string | undefined): readonly Example[] {
  const bearer = key ?? KEY_PLACEHOLDER;
  return [
    {
      title: 'Claude Code',
      where: 'ターミナルで、1 回だけ実行します',
      text: `claude mcp add --transport http oshiete ${url} --header "Authorization: Bearer ${bearer}"`,
    },
    {
      title: 'Cursor',
      where: 'mcp.json に足します',
      text: `${JSON.stringify({ mcpServers: { oshiete: { url, headers: { Authorization: `Bearer ${bearer}` } } } }, null, 2)}\n`,
    },
    {
      title: 'Codex',
      where: 'config.toml に足します',
      text: `[mcp_servers.oshiete]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${bearer}" }\n`,
    },
  ];
}

/** 3 つの例（それぞれ、コピーのボタンつき）。`key` を渡した場合の文は、この DOM の中だけに置く */
export function connectionExamples(url: string, key: string | undefined, ctx: AdminContext): HTMLElement {
  const status = el('p', { class: 'copy-status', role: 'status' });
  const blocks = exampleTexts(url, key).map((example) =>
    el(
      'div',
      { class: 'example' },
      el('div', { class: 'example-head' }, el('h4', {}, example.title), el('span', { class: 'muted' }, example.where)),
      el('pre', { class: 'example-code' }, el('code', {}, example.text)),
      on(
        el(
          'button',
          { type: 'button', class: 'btn outline sm', 'aria-label': `${example.title} の設定をコピー` },
          icon('copy', 16),
          'コピー',
        ),
        'click',
        () => {
          void ctx.copyText(example.text).then((copied) => {
            status.textContent = copied
              ? `${example.title} の設定をコピーしました`
              : 'コピーできませんでした。手で選んでコピーしてください';
          });
        },
      ),
    ),
  );
  return el('div', { class: 'examples' }, ...blocks, status);
}

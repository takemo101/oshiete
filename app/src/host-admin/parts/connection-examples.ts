// MCP クライアントの接続の設定の例（推奨のエージェント 7 つ）。エージェントを選ぶと、その 1 つの例だけを出す。
// 環境変数から読める書き方を、優先する（キーを、設定ファイルに書かずに済む）。キーが渡されたとき（作った直後の 1 回）だけ、キーの値が入る：
//   環境変数のエージェント＝`export OSHIETE_KEY='<キー>'` の行にだけ。設定の例は、`OSHIETE_KEY` を参照する（値は入らない）。
//   agy＝環境変数が使えないので、コマンドと設定ファイルに、キーを直接書く。
// 渡されないとき（常時の例）は、`<キー>` の印のまま。
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import { segmented } from './segmented';

export const KEY_PLACEHOLDER = '<キー>';
/** 環境変数の名前（設定の例が、これを参照する） */
export const KEY_ENV = 'OSHIETE_KEY';

interface Inputs {
  readonly url: string;
  /** 直接書くときのキー（実際のキー、または `<キー>`） */
  readonly key: string;
}

interface AgentSpec {
  readonly id: string;
  /** 選びの名前（短く） */
  readonly label: string;
  readonly name: string;
  /** 環境変数から読める（`export` の行を出す） */
  readonly env: boolean;
  readonly command?: (i: Inputs) => string;
  readonly file?: (i: Inputs) => string;
  readonly where: { readonly user: string; readonly project: string };
  readonly notes: readonly string[];
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const toml = (url: string, tail: string): string => `[mcp_servers.oshiete]\nurl = "${url}"\n${tail}\n`;

/** 推奨のエージェント（並びは、この順） */
export const AGENTS: readonly AgentSpec[] = [
  {
    id: 'omp',
    label: 'omp',
    name: 'oh-my-pi（omp）',
    env: true,
    file: ({ url }) =>
      json({ mcpServers: { oshiete: { type: 'http', url, headers: { Authorization: `Bearer \${${KEY_ENV}}` } } } }),
    where: { user: '~/.omp/agent/mcp.json', project: '.omp/mcp.json' },
    notes: [
      'コマンドはありません。設定ファイルを編集して、セッションで /mcp reload します。確認は /mcp list・/mcp test oshiete です。',
      `環境変数が未設定のままだと、\${${KEY_ENV}} が文字のまま送られて、接続できません。`,
    ],
  },
  {
    id: 'claude',
    label: 'Claude Code',
    name: 'Claude Code',
    env: true,
    command: ({ url }) =>
      `claude mcp add --transport http oshiete ${url} --header 'Authorization: Bearer \${${KEY_ENV}}'`,
    file: ({ url }) =>
      json({ mcpServers: { oshiete: { type: 'http', url, headers: { Authorization: `Bearer \${${KEY_ENV}}` } } } }),
    where: {
      user: '--scope user（コマンドに付けます）',
      project: '.mcp.json（--scope project。初回に承認が要ります）',
    },
    notes: [
      'コマンドは、シングルクォートで囲みます（シェルに、先に展開させないため）。ファイルの例は、プロジェクトの .mcp.json に書くときの形です。',
      `未設定の環境変数は、文字のまま送られて、401 になります。`,
    ],
  },
  {
    id: 'pi',
    label: 'pi',
    name: 'pi',
    env: true,
    command: ({ url }) => `pi mcp add oshiete --url ${url} --bearer-token-env-var ${KEY_ENV}`,
    file: ({ url }) => json({ mcpServers: { oshiete: { url, headers: { Authorization: `Bearer \${${KEY_ENV}}` } } } }),
    where: { user: '~/.pi/agent/mcp.json', project: '.pi/mcp.json（-l。信頼したプロジェクトだけ）' },
    notes: [
      '既定では、ツールは、直接は見えません（スクリプトから呼びます）。直接見せるときは、コマンドに --exposure direct を付けます。',
      '設定を変えたら、セッションで /reload します。環境変数が未設定だと、接続に失敗します。',
    ],
  },
  {
    id: 'agy',
    label: 'agy',
    name: 'agy（Google Antigravity CLI）',
    env: false,
    command: ({ url, key }) => `agy mcp add --type http -H "Authorization: Bearer ${key}" oshiete ${url}`,
    file: ({ url, key }) =>
      json({ mcpServers: { oshiete: { serverUrl: url, headers: { Authorization: `Bearer ${key}` } } } }),
    where: { user: '~/.gemini/config/mcp_config.json', project: '<workspace>/.agents/mcp_config.json' },
    notes: [
      '環境変数が使えないので、キーを、設定ファイルに直接書きます。プロジェクトの設定ファイルに書いたときは、コミットしないでください（キーが漏れます）。',
      '初回に、ツールの許可の確認が出ます。/mcp で状態を見ます。',
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    name: 'Codex',
    env: true,
    command: ({ url }) => `codex mcp add oshiete --url ${url} --bearer-token-env-var ${KEY_ENV}`,
    file: ({ url }) => toml(url, `bearer_token_env_var = "${KEY_ENV}"`),
    where: { user: '~/.codex/config.toml', project: '.codex/config.toml（trusted なプロジェクトだけ）' },
    notes: ['環境変数は、codex を起動するシェルで設定します。設定ファイルには、値でなく、名前を書きます。'],
  },
  {
    id: 'opencode',
    label: 'opencode',
    name: 'opencode',
    env: true,
    command: ({ url }) => `opencode mcp add oshiete --url ${url} --header 'Authorization=Bearer {env:${KEY_ENV}}'`,
    file: ({ url }) =>
      json({
        mcp: {
          servers: {
            oshiete: { type: 'remote', url, headers: { Authorization: `Bearer {env:${KEY_ENV}}` }, oauth: false },
          },
        },
      }),
    where: { user: '~/.config/opencode/opencode.json（--global）', project: 'opencode.json' },
    notes: [
      `この版（v2）の書き方です。古い版は、mcp.<名前> の下に書きます。環境変数は {env:${KEY_ENV}} で参照します（$${KEY_ENV} は展開されません）。`,
      '起動して、/mcps で状態を確かめてください。',
    ],
  },
  {
    id: 'grok',
    label: 'grok',
    name: 'grok（Grok Build）',
    env: true,
    command: ({ url }) =>
      `grok mcp add --transport http oshiete ${url} --header 'Authorization: Bearer \${${KEY_ENV}}'`,
    file: ({ url }) => toml(url, `bearer_token_env_var = "${KEY_ENV}"`),
    where: {
      user: '~/.grok/config.toml',
      project: './.grok/config.toml（--scope project。信頼していないフォルダでは、起動しません）',
    },
    notes: [
      'ツールの名前には、サーバー名が先に付きます（例：oshiete__oshiete_list_surveys）。環境変数が未設定だと、認証を求められます。',
    ],
  },
];

const DEFAULT_AGENT = 'claude';

export interface ExampleBlock {
  readonly title: string;
  readonly text: string;
  /** ブロックの下の 1 行の説明 */
  readonly hint?: string;
}

export interface Example {
  readonly agent: AgentSpec;
  readonly blocks: readonly ExampleBlock[];
}

/** 選んだエージェントの例（`key` があるときだけ、キーの値が入る） */
export function exampleOf(agent: AgentSpec, url: string, key: string | undefined): Example {
  const inputs: Inputs = { url, key: key ?? KEY_PLACEHOLDER };
  const blocks: ExampleBlock[] = [];
  if (agent.env) {
    blocks.push({
      title: 'キーを環境変数に入れる',
      text: `export ${KEY_ENV}='${inputs.key}'`,
      hint: 'この行は、シェルの履歴に残ります。履歴に残したくないときは、環境変数を別の方法で設定してください。',
    });
  }
  if (agent.command !== undefined) blocks.push({ title: '追加のコマンド', text: agent.command(inputs) });
  if (agent.file !== undefined) blocks.push({ title: '設定ファイルの例', text: agent.file(inputs) });
  return { agent, blocks };
}

/** 全エージェントの例（テストと、コピーの中身の確認用） */
export const examplesFor = (url: string, key: string | undefined): readonly Example[] =>
  AGENTS.map((agent) => exampleOf(agent, url, key));

function renderExample(example: Example, ctx: AdminContext, status: HTMLElement): HTMLElement {
  const { agent } = example;
  const blocks = example.blocks.map((block) =>
    el(
      'div',
      { class: 'example' },
      el('h4', {}, block.title),
      el('pre', { class: 'example-code' }, el('code', {}, block.text)),
      block.hint !== undefined && el('p', { class: 'hint' }, block.hint),
      on(
        el(
          'button',
          { type: 'button', class: 'btn outline sm', 'aria-label': `「${block.title}」をコピー` },
          icon('copy', 16),
          'コピー',
        ),
        'click',
        () => {
          void ctx.copyText(block.text).then((copied) => {
            status.textContent = copied
              ? `${agent.name}：「${block.title}」をコピーしました`
              : 'コピーできませんでした。手で選んでコピーしてください';
          });
        },
      ),
    ),
  );
  return el(
    'div',
    { class: 'example-body' },
    ...blocks,
    el(
      'dl',
      { class: 'where' },
      el('div', {}, el('dt', {}, 'ユーザー全体'), el('dd', {}, el('code', { class: 'code' }, agent.where.user))),
      el('div', {}, el('dt', {}, 'プロジェクト'), el('dd', {}, el('code', { class: 'code' }, agent.where.project))),
    ),
    el('ul', { class: 'example-notes' }, ...agent.notes.map((n) => el('li', {}, n))),
  );
}

/** エージェントを選ぶ → その 1 つの例。`radioName`：同じ画面に 2 つ置くときの、ラジオの名前（重ならないように） */
export function connectionExamples(
  url: string,
  key: string | undefined,
  ctx: AdminContext,
  radioName: string,
): HTMLElement {
  const status = el('p', { class: 'copy-status', role: 'status' });
  const body = el('div', {});
  const picker = segmented<string>({
    name: radioName,
    legend: '接続するエージェント',
    value: DEFAULT_AGENT,
    options: AGENTS.map((a) => ({ value: a.id, title: a.label, note: `${a.name} の接続の設定です。` })),
    className: 'seg seg-many',
  });
  const show = (): void => {
    const agent = AGENTS.find((a) => a.id === picker.value()) ?? AGENTS[0];
    if (agent === undefined) return;
    status.textContent = '';
    body.replaceChildren(renderExample(exampleOf(agent, url, key), ctx, status));
  };
  picker.onChange(show);
  show();
  return el('div', { class: 'examples' }, picker.node, body, status);
}

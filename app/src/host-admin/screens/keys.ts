// API キー：AI（MCP）が、この Worker に接続するための鍵。作成・一覧・削除。
// 秘密（`secret`）は、作成の応答にだけ出る。画面は、それを 1 回だけ見せて（parts/issued-key.ts）、閉じたら捨てる。
import type { ApiKey, CreatedKey, KeyScope } from '../api';
import type { AdminContext } from '../context';
import { agoLabel, formatDateTime, untilLabel } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { KEY_SCOPE_LABEL } from '../labels';
import { confirmPanel } from '../parts/confirm-panel';
import { connectionExamples } from '../parts/connection-examples';
import { emptyState } from '../parts/empty-state';
import { failureBanner, failurePanel, firstFailure } from '../parts/failure-banner';
import { nameProblem } from '../parts/invite-names';
import { issuedKey } from '../parts/issued-key';
import { skeleton } from '../parts/loading';
import { segmented } from '../parts/segmented';

/** 期限の選び：日数（`null`＝無期限） */
const EXPIRIES = [
  { value: '7', title: '7 日', days: 7 },
  { value: '30', title: '30 日', days: 30 },
  { value: '90', title: '90 日', days: 90 },
  { value: '365', title: '1 年', days: 365 },
  { value: 'none', title: '無期限', days: null },
] as const;
const DAY_MS = 86_400_000;

const expiryOf = (value: string): string | null => {
  const days = EXPIRIES.find((e) => e.value === value)?.days ?? null;
  return days === null ? null : new Date(Date.now() + days * DAY_MS).toISOString();
};

function keyMeta(key: ApiKey): HTMLElement {
  const item = (label: string, value: string): HTMLElement =>
    el('span', { class: 'meta-item num' }, el('span', { class: 'meta-key' }, label), value);
  const expiry =
    key.status === 'expired'
      ? '期限切れ'
      : key.expiresAt === null
        ? '無期限'
        : `${untilLabel(key.expiresAt)}（${formatDateTime(key.expiresAt)}）`;
  return el(
    'p',
    { class: 'meta' },
    item('期限', expiry),
    item('最終使用', key.lastUsedAt === null ? 'まだ' : agoLabel(key.lastUsedAt)),
    item('作成', formatDateTime(key.createdAt)),
  );
}

export async function mountKeys(host: HTMLElement, ctx: AdminContext): Promise<void> {
  host.replaceChildren(el('h2', { class: 'page-title', tabindex: '-1' }, 'API キー'), skeleton(2));
  const retry = (): void => void mountKeys(host, ctx);
  const [keys, who] = await Promise.all([ctx.client.apiKeys(), ctx.client.whoami()]);
  if (!keys.ok) return host.replaceChildren(failurePanel(firstFailure(keys.errors), retry));

  let rows: readonly ApiKey[] = keys.value;
  let deleting: string | undefined;
  /** 作った直後だけ持つキー（閉じたら、捨てる） */
  let created: CreatedKey | undefined;

  const issuedHost = el('div', {});
  const listHost = el('div', { class: 'stack' });

  // ---------- 作成 ----------
  const name = el('input', {
    type: 'text',
    class: 'input',
    maxlength: '120',
    autocomplete: 'off',
    placeholder: '例：Claude Code（自分の PC）',
  });
  const scope = segmented<KeyScope>({
    name: 'key-scope',
    legend: '権限',
    value: 'full',
    options: [
      {
        value: 'full',
        title: '全部',
        note: 'アンケートの追加・編集・削除・結果の読み取りが、できます。',
        icon: 'open',
      },
      {
        value: 'read',
        title: '読み取りのみ',
        note: '一覧・定義・集計・回答を、読むだけです。書き込みは、できません。',
        icon: 'closed',
      },
    ],
  });
  const expiry = segmented<string>({
    name: 'key-expiry',
    legend: '期限',
    value: '90',
    options: EXPIRIES.map((e) => ({
      value: e.value,
      title: e.title,
      note:
        e.days === null
          ? '期限がありません。使わなくなったら、削除してください。'
          : `${e.title}たつと、使えなくなります。`,
    })),
  });
  const message = el('div', { class: 'panel-message' });
  const submit = el('button', { type: 'submit', class: 'btn primary' }, 'API キーを作る');
  const form = el(
    'form',
    { class: 'card setting', 'aria-label': 'API キーを作る', novalidate: true },
    el(
      'div',
      { class: 'setting-head' },
      el('h3', { class: 'setting-title' }, 'API キーを作る'),
      el('p', { class: 'setting-lead' }, '作ると、キーを 1 回だけ表示します。'),
    ),
    el(
      'div',
      { class: 'setting-body' },
      el('label', { class: 'field-label-block' }, 'キーの名前（用途のメモ）', name),
      scope.node,
      expiry.node,
      message,
      el('div', { class: 'actions' }, submit),
    ),
  );
  on(form, 'submit', (event) => {
    event.preventDefault();
    const trimmed = name.value.trim();
    const problem = nameProblem(trimmed);
    if (problem !== undefined) {
      message.replaceChildren(
        failureBanner({ kind: 'shape', status: undefined, messages: [`キーの名前：${problem}。`] }),
      );
      name.focus();
      return;
    }
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void ctx.client
      .createKey({ name: trimmed, scope: scope.value(), expiresAt: expiryOf(expiry.value()) })
      .then((result) => {
        submit.removeAttribute('aria-busy');
        submit.disabled = false;
        if (!result.ok) {
          message.replaceChildren(failureBanner(firstFailure(result.errors)));
          return;
        }
        name.value = '';
        created = result.value;
        drawIssued();
        void reload();
      });
  });

  // ---------- 作った直後の 1 回 ----------
  function drawIssued(): void {
    if (created === undefined) {
      issuedHost.replaceChildren();
      return;
    }
    issuedHost.replaceChildren(
      issuedKey(
        {
          key: created.key,
          secret: created.secret,
          onClose: () => {
            created = undefined;
          },
        },
        ctx,
      ),
    );
  }

  // ---------- 一覧 ----------
  async function reload(): Promise<void> {
    const result = await ctx.client.apiKeys();
    if (!result.ok) {
      listHost.replaceChildren(failurePanel(firstFailure(result.errors), () => void reload()));
      return;
    }
    rows = result.value;
    drawList();
  }

  function rowOf(key: ApiKey): HTMLElement {
    const expired = key.status === 'expired';
    return el(
      'li',
      { class: 'card invite-row', 'data-key': key.id },
      el(
        'div',
        { class: 'survey-card-row' },
        el(
          'div',
          { class: 'survey-card-main' },
          el(
            'p',
            { class: 'response-head' },
            el('strong', { class: 'invite-name' }, key.name),
            el(
              'span',
              { class: key.scope === 'read' ? 'chip chip-warn' : 'chip chip-neutral' },
              KEY_SCOPE_LABEL[key.scope],
            ),
            expired && el('span', { class: 'chip chip-danger' }, icon('expired', 14), '期限切れ'),
            el('code', { class: 'code meta-id' }, `${key.prefix}…`),
          ),
          keyMeta(key),
        ),
        el(
          'div',
          { class: 'survey-card-actions' },
          on(
            el(
              'button',
              { type: 'button', class: 'btn ghost sm danger-text', 'aria-label': `API キー「${key.name}」を削除` },
              icon('trash', 16),
              '削除…',
            ),
            'click',
            () => {
              deleting = key.id;
              drawList();
              listHost.querySelector<HTMLElement>('.panel button')?.focus();
            },
          ),
        ),
      ),
      deleting === key.id &&
        confirmPanel({
          heading: `API キー「${key.name}」を削除する`,
          warning:
            '削除すると、このキーは、すぐ使えなくなります。このキーで接続している AI は、接続できなくなります。元に戻せません。',
          expected: undefined,
          actionLabel: '削除する',
          run: () => ctx.client.deleteKey(key.id),
          done: () => {
            deleting = undefined;
            ctx.toast(`API キー「${key.name}」を削除しました。`);
            void reload();
          },
          cancel: () => {
            deleting = undefined;
            drawList();
          },
        }),
    );
  }

  function drawList(): void {
    listHost.replaceChildren(
      rows.length === 0
        ? emptyState(
            'まだ、API キーがありません',
            '上のフォームで作ると、AI から、この画面のアンケートを操作できます。',
          )
        : el('ul', { class: 'stack-list' }, ...rows.map(rowOf)),
    );
  }

  drawList();
  host.replaceChildren(
    el('div', { class: 'page-head' }, el('h2', { class: 'page-title', tabindex: '-1' }, 'API キー')),
    el(
      'p',
      { class: 'muted' },
      'AI（MCP に対応したアプリ）が、この管理画面と同じ Worker に接続するための鍵です。権限と期限を決めて作り、使わなくなったら削除してください。',
    ),
    ...(who.ok && who.value.auth === 'access'
      ? [
          el(
            'p',
            { class: 'banner banner-warn', role: 'note' },
            icon('alert', 18),
            el(
              'span',
              { class: 'banner-body' },
              'Cloudflare Access を使っています。/mcp は、Access の対象外（バイパス）にしてください。そうしないと、AI は接続できません。',
            ),
          ),
        ]
      : []),
    issuedHost,
    form,
    listHost,
    el(
      'section',
      { class: 'card' },
      el('h3', {}, '接続の設定の例'),
      el(
        'p',
        { class: 'muted' },
        `接続先は ${ctx.mcpUrl} です。使うエージェントを選んでください。<キー> には、作ったときに表示した API キーを入れます。キーを設定ファイルに直接書くときは、そのファイルをコミットしないでください。`,
      ),
      connectionExamples(ctx.mcpUrl, undefined, ctx, 'agent-list'),
    ),
  );
}

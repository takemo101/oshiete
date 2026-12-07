// @vitest-environment jsdom
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { apiKey, SECRET, survey } from './fixtures';
import { type Call, fakeFetch, json, mount, route } from './support';

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  localStorage.clear();
});

const MCP = () => `${window.location.origin}/mcp`;
const keysRoute = (...items: Record<string, unknown>[]) => route('GET', '/api/admin/keys', json({ keys: items }));
const CREATED = {
  key: apiKey({ id: 'key_new', name: '手元の PC', prefix: 'osk_NewKey', status: undefined }),
  secret: SECRET,
};
const create = (reply = json(CREATED, 201)) => route('POST', '/api/admin/keys', reply);
const listRoute = route('GET', '/api/admin/surveys', json([survey()]));
const post = (calls: readonly Call[]): Call | undefined => calls.find((c) => c.method === 'POST');

function expectNoSecrets(): void {
  expect(document.body.textContent).not.toContain('SECRETKEY');
  expect(document.body.innerHTML).not.toContain('SECRETKEY');
  for (const input of document.querySelectorAll('input, textarea')) {
    expect((input as HTMLInputElement).value).not.toContain('SECRETKEY');
  }
  expect(window.location.href).not.toContain('SECRETKEY');
  expect(JSON.stringify({ ...localStorage })).not.toContain('SECRETKEY');
}

describe('ナビと一覧', () => {
  test('ヘッダーに「API キー」。押すと、#/keys へ。一覧の画面からも行ける（狭い画面は、ヘッダーのリンクを隠すため）', async () => {
    const { fetch } = fakeFetch(listRoute, keysRoute());
    const { root } = await mount(fetch);
    const nav = within(within(root).getByRole('navigation', { name: '主なメニュー' }));
    expect(nav.getByRole('link', { name: 'API キー' })).toHaveAttribute('href', '#/keys');
    expect(within(root).getByRole('link', { name: /API キー（AI の接続）/ })).toHaveAttribute('href', '#/keys');
  });

  test('名前・prefix・権限・期限（あと n 日／期限切れ／無期限）・最終使用（まだ）を出す', async () => {
    vi.setSystemTime(new Date('2026-12-07T00:00:00.000Z'));
    const { fetch } = fakeFetch(
      keysRoute(
        apiKey(),
        apiKey({
          id: 'key_b',
          name: '読むだけ',
          scope: 'read',
          prefix: 'osk_Zzz999',
          expiresAt: '2026-12-17T00:00:00.000Z',
          lastUsedAt: '2026-12-06T23:00:00.000Z',
        }),
        apiKey({ id: 'key_c', name: '古い鍵', expiresAt: '2026-11-01T00:00:00.000Z', status: 'expired' }),
      ),
    );
    const { root } = await mount(fetch, '#/keys');
    const rows = [...root.querySelectorAll<HTMLElement>('[data-key]')].map((r) => within(r));
    expect(rows).toHaveLength(3);
    expect(rows[0]?.getByText('Claude Code（自分の PC）')).toBeInTheDocument();
    expect(rows[0]?.getByText('osk_Abc123…')).toBeInTheDocument();
    expect(rows[0]?.getByText('全部')).toBeInTheDocument();
    expect(rows[0]?.getByText('無期限')).toBeInTheDocument();
    expect(rows[0]?.getByText('まだ')).toBeInTheDocument();
    expect(rows[1]?.getByText('読み取りのみ')).toBeInTheDocument();
    expect(rows[1]?.getByText(/あと 10 日/)).toBeInTheDocument();
    expect(rows[1]?.getByText('1 時間前')).toBeInTheDocument();
    expect(rows[2]?.getAllByText('期限切れ').length).toBeGreaterThan(0);
  });

  test('キーがないときは、空の状態。接続の設定の例は、<キー> の印で出す（キーは入らない）', async () => {
    const { fetch } = fakeFetch(keysRoute());
    const { root } = await mount(fetch, '#/keys');
    expect(within(root).getByText('まだ、API キーがありません')).toBeInTheDocument();
    const examples = root.querySelector('.examples') as HTMLElement;
    expect(examples.textContent).toContain('claude mcp add --transport http oshiete');
    expect(examples.textContent).toContain(MCP());
    expect(examples.textContent).toContain('Authorization: Bearer <キー>');
    expect(examples.textContent).toContain('[mcp_servers.oshiete]');
    expect(examples.textContent).toContain('"mcpServers"');
  });

  test('Access のときだけ、/mcp を Access の対象外にする旨を 1 文出す', async () => {
    const withAuth = (auth: string) =>
      fakeFetch(keysRoute(), route('GET', '/api/admin/whoami', json({ ok: true, auth, user: 'me@example.com' })));
    const access = await mount(withAuth('access').fetch, '#/keys');
    expect(within(access.root).getByRole('note')).toHaveTextContent('/mcp は、Access の対象外');
    const basic = await mount(withAuth('basic').fetch, '#/keys');
    expect(within(basic.root).queryByText(/Access の対象外/)).toBeNull();
  });

  test('失敗したら、理由と「もう一度読み込む」', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/keys', json({ ok: false, error: 'x', message: '混み合っています' }, 503)),
    );
    const { root } = await mount(fetch, '#/keys');
    expect(within(root).getByRole('alert')).toHaveTextContent('混み合っています');
    expect(within(root).getByRole('button', { name: 'もう一度読み込む' })).toBeInTheDocument();
  });
});

describe('作成（秘密は、1 回だけ）', () => {
  test('名前・権限・期限を本文に入れて POST する（既定は 全部・90 日）。X-Requested-With つき', async () => {
    vi.setSystemTime(new Date('2026-12-07T00:00:00.000Z'));
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    const form = within(within(root).getByRole('form', { name: 'API キーを作る' }));
    expect(form.getByRole('radio', { name: '全部' })).toBeChecked();
    expect(form.getByRole('radio', { name: '90 日' })).toBeChecked();
    await user.type(form.getByRole('textbox'), '  手元の PC  ');
    await user.click(form.getByRole('button', { name: 'API キーを作る' }));
    await within(root).findByRole('region', { name: /API キー「手元の PC」を作りました/ });
    expect(post(calls)?.body).toEqual({ name: '手元の PC', scope: 'full', expiresAt: '2027-03-07T00:00:00.000Z' });
    expect(post(calls)?.headers['X-Requested-With']).toBe('oshiete');
  });

  test('権限（読み取りのみ）と期限（無期限・7 日・1 年）の選びが、本文に入る', async () => {
    vi.setSystemTime(new Date('2026-12-07T00:00:00.000Z'));
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    const form = within(within(root).getByRole('form', { name: 'API キーを作る' }));
    await user.type(form.getByRole('textbox'), 'a');
    await user.click(form.getByRole('radio', { name: '読み取りのみ' }));
    await user.click(form.getByRole('radio', { name: '無期限' }));
    await user.click(form.getByRole('button', { name: 'API キーを作る' }));
    await waitFor(() => expect(post(calls)).toBeDefined());
    expect(post(calls)?.body).toEqual({ name: 'a', scope: 'read', expiresAt: null });

    await user.click(form.getByRole('radio', { name: '7 日' }));
    await user.click(form.getByRole('radio', { name: '1 年' }));
    await user.type(form.getByRole('textbox'), 'b');
    await user.click(form.getByRole('button', { name: 'API キーを作る' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'POST')[1]?.body).toEqual({
      name: 'b',
      scope: 'read',
      expiresAt: '2027-12-07T00:00:00.000Z',
    });
  });

  test('空の名前・長すぎる名前は、送らない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    const form = within(within(root).getByRole('form', { name: 'API キーを作る' }));
    await user.click(form.getByRole('button', { name: 'API キーを作る' }));
    expect(form.getByRole('alert')).toHaveTextContent('名前が空です');
    await user.type(form.getByRole('textbox'), 'あ'.repeat(61));
    await user.click(form.getByRole('button', { name: 'API キーを作る' }));
    expect(form.getByRole('alert')).toHaveTextContent('60 文字まで');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  test('作った直後：キーを 1 回だけ出す（コピー・保存）。接続の設定の例には、キーが入る', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root, copied, saved } = await mount(fetch, '#/keys');
    await user.type(within(root).getByRole('textbox', { name: /キーの名前/ }), '手元の PC');
    await user.click(within(root).getByRole('button', { name: 'API キーを作る' }));
    const panel = within(await within(root).findByRole('region', { name: /を作りました/ }));
    expect(panel.getByLabelText('API キー（この 1 回だけ表示）')).toHaveValue(SECRET);
    expect(panel.getByRole('note')).toHaveTextContent('二度と表示されません');
    await user.click(panel.getByRole('button', { name: 'キーをコピー' }));
    await waitFor(() => expect(copied).toEqual([SECRET]));
    await user.click(panel.getByRole('button', { name: 'ファイルとして保存' }));
    expect(saved).toEqual([{ filename: 'osk_NewKey-api-key.txt', text: `${SECRET}\n` }]);
    // 3 つの例には、キーが入る
    const code = [
      ...panel.getAllByRole('code', { hidden: true }).map((c) => c.textContent ?? ''),
      ...[...root.querySelectorAll('.notice-card pre code')].map((c) => c.textContent ?? ''),
    ].join('\n');
    expect(code).toContain(
      `claude mcp add --transport http oshiete ${MCP()} --header "Authorization: Bearer ${SECRET}"`,
    );
    expect(code).toContain(`"Authorization": "Bearer ${SECRET}"`);
    expect(code).toContain(`http_headers = { Authorization = "Bearer ${SECRET}" }`);
    await user.click(panel.getByRole('button', { name: 'Codex の設定をコピー' }));
    await waitFor(() => expect(copied.at(-1)).toContain(`url = "${MCP()}"`));
    // 下の、一覧側の例は、<キー> のまま
    const lower = [...root.querySelectorAll('.examples')].at(-1) as HTMLElement;
    expect(lower.textContent).toContain('<キー>');
    expect(lower.textContent).not.toContain('SECRETKEY');
  });

  test('閉じる前に確認する。閉じたら、キーは、画面のどこにも残らない（戻る／閉じる）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    await user.type(within(root).getByRole('textbox', { name: /キーの名前/ }), '手元の PC');
    await user.click(within(root).getByRole('button', { name: 'API キーを作る' }));
    const panel = within(await within(root).findByRole('region', { name: /を作りました/ }));
    await user.click(panel.getByRole('button', { name: '閉じる' }));
    expect(panel.getByRole('group', { name: '閉じる前の確認' })).toHaveTextContent('二度と表示されません');
    await user.click(panel.getByRole('button', { name: '戻る' }));
    expect(panel.getByLabelText('API キー（この 1 回だけ表示）')).toHaveValue(SECRET);
    await user.click(panel.getByRole('button', { name: '閉じる' }));
    await user.click(panel.getByRole('button', { name: '閉じる（二度と表示されません）' }));
    expect(within(root).queryByRole('region', { name: /を作りました/ })).toBeNull();
    expectNoSecrets();
  });

  test('別の画面へ移って戻っても、キーは出ない', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute(), listRoute);
    const { root, app } = await mount(fetch, '#/keys');
    await user.type(within(root).getByRole('textbox', { name: /キーの名前/ }), '手元の PC');
    await user.click(within(root).getByRole('button', { name: 'API キーを作る' }));
    await within(root).findByRole('region', { name: /を作りました/ });
    window.location.hash = '#/';
    await new Promise((r) => setTimeout(r, 0));
    await app.ready();
    window.location.hash = '#/keys';
    await new Promise((r) => setTimeout(r, 0));
    await app.ready();
    expectNoSecrets();
  });

  test('サーバーの失敗（400 invalid-key・409 key-limit）：理由を出し、キーの表示はしない', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      create(json({ ok: false, kind: 'key-limit', error: 'key-limit', message: 'API キーは、50 個までです' }, 409)),
      keysRoute(),
    );
    const { root } = await mount(fetch, '#/keys');
    await user.type(within(root).getByRole('textbox', { name: /キーの名前/ }), 'x');
    await user.click(within(root).getByRole('button', { name: 'API キーを作る' }));
    const alert = await within(root).findByRole('alert');
    expect(alert).toHaveTextContent('API キーは、50 個までです');
    expect(alert).not.toHaveTextContent('key-limit');
    expect(within(root).queryByRole('region', { name: /を作りました/ })).toBeNull();
  });
});

describe('削除', () => {
  test('確認してから DELETE する。やめれば、何も送らない', async () => {
    const user = userEvent.setup();
    let deleted = false;
    const { fetch, calls } = fakeFetch(
      route('DELETE', '/api/admin/keys/key_a', () => {
        deleted = true;
        return json({ ok: true });
      }),
      (call) =>
        call.method === 'GET' && call.path === '/api/admin/keys'
          ? json({ keys: deleted ? [] : [apiKey()] })
          : undefined,
    );
    const { root } = await mount(fetch, '#/keys');
    await user.click(within(root).getByRole('button', { name: /「Claude Code（自分の PC）」を削除/ }));
    const form = within(within(root).getByRole('form', { name: /を削除する/ }));
    expect(form.getByText(/すぐ使えなくなります/)).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'やめる' }));
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
    await user.click(within(root).getByRole('button', { name: /を削除/ }));
    await user.click(
      within(within(root).getByRole('form', { name: /を削除する/ })).getByRole('button', { name: '削除する' }),
    );
    await waitFor(() => expect(within(root).getByText('まだ、API キーがありません')).toBeInTheDocument());
    expect(calls.find((c) => c.method === 'DELETE')?.headers['X-Requested-With']).toBe('oshiete');
    expect(within(root).getByText(/を削除しました/)).toBeInTheDocument();
  });

  test('404 key-not-found などの失敗は、その場に出す', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route(
        'DELETE',
        '/api/admin/keys/key_a',
        json({ ok: false, kind: 'key-not-found', error: 'key-not-found', message: 'そのキーは、ありません' }, 404),
      ),
      keysRoute(apiKey()),
    );
    const { root } = await mount(fetch, '#/keys');
    await user.click(within(root).getByRole('button', { name: /を削除/ }));
    await user.click(
      within(within(root).getByRole('form', { name: /を削除する/ })).getByRole('button', { name: '削除する' }),
    );
    expect(await within(root).findByRole('alert')).toHaveTextContent('そのキーは、ありません');
  });
});

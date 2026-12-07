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

type User = ReturnType<typeof userEvent.setup>;
/** 「API キーを作る」を押して、フォームのモーダルを開く */
async function openCreate(root: HTMLElement, user: User) {
  await user.click(within(root).getByRole('button', { name: 'API キーを作る' }));
  return within(await within(root).findByRole('dialog', { name: 'API キーを作る' }));
}
/** 名前を入れて「作る」まで押す */
async function submitCreate(root: HTMLElement, user: User, name: string) {
  const form = await openCreate(root, user);
  await user.type(form.getByRole('textbox', { name: /キーの名前/ }), name);
  await user.click(form.getByRole('button', { name: '作る' }));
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

  test('キーがないときは、空の状態', async () => {
    const { fetch } = fakeFetch(keysRoute());
    const { root } = await mount(fetch, '#/keys');
    expect(within(root).getByText('まだ、API キーがありません')).toBeInTheDocument();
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
  test('[API キーを作る]でフォームのモーダルが開く（初期のフォーカスは名前）。既定は 全部・90 日。本文に、名前・権限・期限が入る。X-Requested-With つき', async () => {
    vi.setSystemTime(new Date('2026-12-07T00:00:00.000Z'));
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    expect(within(root).queryByRole('form', { name: 'API キーを作る' })).toBeNull();
    const form = await openCreate(root, user);
    expect(form.getByRole('textbox', { name: /キーの名前/ })).toHaveFocus();
    expect(form.getByRole('radio', { name: '全部' })).toBeChecked();
    expect(form.getByRole('radio', { name: '90 日' })).toBeChecked();
    await user.type(form.getByRole('textbox'), '  手元の PC  ');
    await user.click(form.getByRole('button', { name: '作る' }));
    await within(root).findByRole('dialog', { name: /API キー「手元の PC」を作りました/ });
    expect(post(calls)?.body).toEqual({ name: '手元の PC', scope: 'full', expiresAt: '2027-03-07T00:00:00.000Z' });
    expect(post(calls)?.headers['X-Requested-With']).toBe('oshiete');
    // 同じダイアログの中身が差し替わる（開き直さない）
    expect(root.querySelectorAll('dialog')).toHaveLength(1);
  });

  test('権限（読み取りのみ）と期限（無期限・7 日・1 年）の選びが、本文に入る', async () => {
    vi.setSystemTime(new Date('2026-12-07T00:00:00.000Z'));
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    const form = await openCreate(root, user);
    await user.type(form.getByRole('textbox'), 'a');
    await user.click(form.getByRole('radio', { name: '読み取りのみ' }));
    await user.click(form.getByRole('radio', { name: '無期限' }));
    await user.click(form.getByRole('button', { name: '作る' }));
    await waitFor(() => expect(post(calls)).toBeDefined());
    expect(post(calls)?.body).toEqual({ name: 'a', scope: 'read', expiresAt: null });

    const again = await (async () => {
      const dialog = root.querySelector('dialog') as HTMLElement;
      await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
      await user.click(within(dialog).getByRole('button', { name: '閉じる（二度と表示されません）' }));
      return openCreate(root, user);
    })();
    await user.click(again.getByRole('radio', { name: '7 日' }));
    await user.click(again.getByRole('radio', { name: '1 年' }));
    await user.type(again.getByRole('textbox'), 'b');
    await user.click(again.getByRole('button', { name: '作る' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'POST')[1]?.body).toEqual({
      name: 'b',
      scope: 'full',
      expiresAt: '2027-12-07T00:00:00.000Z',
    });
  });

  test('空の名前・長すぎる名前は、送らない。入力が（権限の変更だけでも）あるとき、やめるは確認する', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    const form = await openCreate(root, user);
    await user.click(form.getByRole('button', { name: '作る' }));
    expect(form.getByRole('alert')).toHaveTextContent('名前が空です');
    await user.type(form.getByRole('textbox'), 'あ'.repeat(61));
    await user.click(form.getByRole('button', { name: '作る' }));
    expect(form.getByRole('alert')).toHaveTextContent('60 文字まで');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    await user.click(form.getByRole('button', { name: 'やめる' }));
    expect(form.getByRole('group', { name: '閉じる前の確認' })).toHaveTextContent('入力した内容は、消えます');
    expect(form.getByRole('button', { name: '戻る' })).toHaveFocus();
    await user.click(form.getByRole('button', { name: 'やめる（入力が消えます）' }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(within(root).getByRole('button', { name: 'API キーを作る' })).toHaveFocus();
  });

  test('入力がなければ、やめる・Esc・背景で、すぐ閉じる。二度押しても、1 回しか送らない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    let form = await openCreate(root, user);
    await user.click(form.getByRole('button', { name: 'やめる' }));
    expect(root.querySelector('dialog')).toBeNull();
    form = await openCreate(root, user);
    (root.querySelector('dialog') as HTMLElement).dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('dialog')).toBeNull();
    form = await openCreate(root, user);
    await user.click(root.querySelector('dialog') as HTMLElement);
    expect(root.querySelector('dialog')).toBeNull();
    form = await openCreate(root, user);
    await user.type(form.getByRole('textbox'), 'x');
    const submit = form.getByRole('button', { name: '作る' });
    await user.dblClick(submit);
    await within(root).findByRole('dialog', { name: /を作りました/ });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  test('作った直後：キーを 1 回だけ出す（コピー・保存）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root, copied, saved } = await mount(fetch, '#/keys');
    await submitCreate(root, user, '手元の PC');
    const panel = within(await within(root).findByRole('dialog', { name: /を作りました/ }));
    expect(panel.getByLabelText('API キー（この 1 回だけ表示）')).toHaveValue(SECRET);
    expect(panel.getByRole('note')).toHaveTextContent('二度と表示されません');
    await user.click(panel.getByRole('button', { name: 'キーをコピー' }));
    await waitFor(() => expect(copied).toEqual([SECRET]));
    await user.click(panel.getByRole('button', { name: 'ファイルとして保存' }));
    expect(saved).toEqual([{ filename: 'osk_NewKey-api-key.txt', text: `${SECRET}\n` }]);
  });

  test('閉じる前に確認する。閉じたら、キーは、画面のどこにも残らない（戻る／閉じる）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    await submitCreate(root, user, '手元の PC');
    const panel = within(await within(root).findByRole('dialog', { name: /を作りました/ }));
    await user.click(panel.getByRole('button', { name: '閉じる' }));
    expect(panel.getByRole('group', { name: '閉じる前の確認' })).toHaveTextContent('二度と表示されません');
    await user.click(panel.getByRole('button', { name: '戻る' }));
    expect(panel.getByLabelText('API キー（この 1 回だけ表示）')).toHaveValue(SECRET);
    await user.click(panel.getByRole('button', { name: '閉じる' }));
    await user.click(panel.getByRole('button', { name: '閉じる（二度と表示されません）' }));
    expect(within(root).queryByRole('dialog', { name: /を作りました/ })).toBeNull();
    expectNoSecrets();
  });

  test('別の画面へ移って戻っても、キーは出ない', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute(), listRoute);
    const { root, app } = await mount(fetch, '#/keys');
    await submitCreate(root, user, '手元の PC');
    await within(root).findByRole('dialog', { name: /を作りました/ });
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
    await submitCreate(root, user, 'x');
    const alert = await within(root).findByRole('alert');
    expect(alert).toHaveTextContent('API キーは、50 個までです');
    expect(alert).not.toHaveTextContent('key-limit');
    expect(within(root).queryByRole('dialog', { name: /を作りました/ })).toBeNull();
  });
});

describe('削除（確認のモーダル）', () => {
  const openDelete = async (root: HTMLElement, user: User) => {
    await user.click(within(root).getByRole('button', { name: /「Claude Code（自分の PC）」を削除/ }));
    return within(await within(root).findByRole('dialog', { name: /を削除する/ }));
  };

  test('開くと、初期のフォーカスは「やめる」。やめる・Esc・背景では、何も送らず、「削除…」にフォーカスが戻る。実行すると DELETE して閉じ、一覧が更新される', async () => {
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
    const trigger = within(root).getByRole('button', { name: /「Claude Code（自分の PC）」を削除/ });
    let dialog = await openDelete(root, user);
    expect(dialog.getByText(/すぐ使えなくなります/)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'やめる' })).toHaveFocus();
    await user.click(dialog.getByRole('button', { name: 'やめる' }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
    await openDelete(root, user);
    (root.querySelector('dialog') as HTMLElement).dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('dialog')).toBeNull();
    await openDelete(root, user);
    await user.click(root.querySelector('dialog') as HTMLElement);
    expect(root.querySelector('dialog')).toBeNull();
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
    dialog = await openDelete(root, user);
    await user.click(dialog.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(within(root).getByText('まだ、API キーがありません')).toBeInTheDocument());
    expect(root.querySelector('dialog')).toBeNull();
    expect(calls.find((c) => c.method === 'DELETE')?.headers['X-Requested-With']).toBe('oshiete');
    expect(within(root).getByText(/を削除しました/)).toBeInTheDocument();
  });

  test('404 key-not-found などの失敗は、モーダルの中に出す（閉じない。もう一度、押せる）', async () => {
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
    const dialog = await openDelete(root, user);
    await user.click(dialog.getByRole('button', { name: '削除する' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('そのキーは、ありません');
    expect(root.querySelector('dialog')).not.toBeNull();
    expect(dialog.getByRole('button', { name: '削除する' })).toBeEnabled();
    expect(dialog.getByRole('button', { name: 'やめる' })).toBeEnabled();
  });

  test('実行中は、二重に送らない（実行・やめるとも、無効）', async () => {
    const user = userEvent.setup();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { fetch, calls } = fakeFetch(
      (call) => (call.method === 'DELETE' ? undefined : undefined),
      keysRoute(apiKey()),
    );
    const slow: typeof fetch = async (input, init) => {
      if (init?.method === 'DELETE') await gate;
      return fetch(input, init);
    };
    const { root } = await mount(slow, '#/keys');
    const dialog = await openDelete(root, user);
    const run = dialog.getByRole('button', { name: '削除する' });
    await user.click(run);
    expect(run).toBeDisabled();
    expect(run).toHaveAttribute('aria-busy', 'true');
    expect(dialog.getByRole('button', { name: 'やめる' })).toBeDisabled();
    await user.click(run);
    (root.querySelector('dialog') as HTMLElement).dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('dialog')).not.toBeNull(); // 実行中は、Esc でも閉じない
    release?.();
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1));
  });
});

const AGENT_LABELS = ['omp', 'Claude Code', 'pi', 'agy', 'Codex', 'opencode', 'grok'];
/** 選んだエージェントの例の、コード全部（ブロックごと） */
const codeBlocks = (scope: HTMLElement): string[] =>
  [...scope.querySelectorAll('pre code')].map((c) => c.textContent ?? '');

/** 環境変数の参照（展開されない文字として、そのまま書く） */
const REF = `$${'{'}OSHIETE_KEY}`;

/** 各エージェントのコマンドの頭（選んでいないエージェントのコマンドは、出ない） */
const COMMAND_HEAD: Readonly<Record<string, string>> = {
  'Claude Code': 'claude mcp add',
  pi: 'pi mcp add',
  agy: 'agy mcp add',
  Codex: 'codex mcp add',
  opencode: 'opencode mcp add',
  grok: 'grok mcp add',
};

/** 7 つのエージェントごとに、例に含まれるはずの文（環境変数の参照・コマンド・設定ファイル） */
const EXPECTED: Readonly<Record<string, readonly string[]>> = {
  omp: ['"type": "http"', `Bearer ${REF}`, '.omp/mcp.json'],
  'Claude Code': ['claude mcp add --transport http oshiete', `--header 'Authorization: Bearer ${REF}'`, '.mcp.json'],
  pi: ['pi mcp add oshiete --url', '--bearer-token-env-var OSHIETE_KEY', '.pi/mcp.json'],
  agy: ['agy mcp add --type http -H "Authorization: Bearer', '"serverUrl"', '.agents/mcp_config.json'],
  Codex: ['codex mcp add oshiete --url', 'bearer_token_env_var = "OSHIETE_KEY"', '.codex/config.toml'],
  opencode: ["--header 'Authorization=Bearer {env:OSHIETE_KEY}'", '"servers"', '"oauth": false'],
  grok: ['grok mcp add --transport http oshiete', 'bearer_token_env_var = "OSHIETE_KEY"', './.grok/config.toml'],
};

describe('接続の設定の例（推奨のエージェント 7 つ）', () => {
  const pickerOf = (scope: HTMLElement) => within(within(scope).getByRole('group', { name: '接続するエージェント' }));

  test('7 つから選ぶ（Cursor はない）。既定は Claude Code。選んだ 1 つの例だけを出す', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(keysRoute());
    const { root } = await mount(fetch, '#/keys');
    const picker = pickerOf(root);
    expect(picker.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(AGENT_LABELS);
    expect(within(root).queryByText('Cursor')).toBeNull();
    expect(picker.getByRole('radio', { name: 'Claude Code' })).toBeChecked();
    const examples = root.querySelector('.examples') as HTMLElement;
    expect(examples.textContent).toContain(`claude mcp add --transport http oshiete ${MCP()}`);
    expect(examples.textContent).not.toContain('codex mcp add');
    for (const label of AGENT_LABELS) {
      await user.click(picker.getByRole('radio', { name: label }));
      const text = (root.querySelector('.examples') as HTMLElement).textContent ?? '';
      for (const expected of EXPECTED[label] ?? []) expect(text).toContain(expected);
      expect(text).toContain(MCP());
      // 選んでいないエージェントのコマンドは、出ない
      for (const [other, head] of Object.entries(COMMAND_HEAD)) {
        if (other !== label) expect(text).not.toContain(head);
      }
    }
  });

  test('一覧の下の例（常時）：どの例にも、キーの値は入らない。<キー> の印のまま。注意の 1 文もある', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(keysRoute());
    const { root } = await mount(fetch, '#/keys');
    const section = within(root).getByRole('heading', { name: '接続の設定の例' }).closest('section') as HTMLElement;
    expect(section.textContent).toContain('そのファイルをコミットしないでください');
    for (const label of AGENT_LABELS) {
      await user.click(pickerOf(section).getByRole('radio', { name: label }));
      const text = codeBlocks(section).join('\n');
      expect(text).not.toContain('osk_');
      expect(text).toContain('<キー>');
    }
    await user.click(pickerOf(section).getByRole('radio', { name: 'Codex' }));
    expect(codeBlocks(section)[0]).toBe("export OSHIETE_KEY='<キー>'");
  });

  test('作った直後：環境変数のエージェントは、export の行にだけキーが入る（設定の例は、環境変数を参照する）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    await submitCreate(root, user, '手元の PC');
    const panel = (await within(root).findByRole('dialog', { name: /を作りました/ })) as HTMLElement;
    expect(panel.textContent).toContain('そのファイルをコミットしないでください');
    for (const label of ['omp', 'Claude Code', 'pi', 'Codex', 'opencode', 'grok']) {
      await user.click(pickerOf(panel).getByRole('radio', { name: label }));
      const blocks = codeBlocks(panel);
      expect(blocks[0]).toBe(`export OSHIETE_KEY='${SECRET}'`);
      expect(blocks.filter((b) => b.includes(SECRET))).toHaveLength(1);
      expect(panel.textContent).toContain('シェルの履歴に残ります');
    }
  });

  test('agy：環境変数が使えないので、キー入りのコマンドと設定ファイル（export の行はない）。コミットしない注意が出る', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    await submitCreate(root, user, '手元の PC');
    const panel = (await within(root).findByRole('dialog', { name: /を作りました/ })) as HTMLElement;
    await user.click(pickerOf(panel).getByRole('radio', { name: 'agy' }));
    const blocks = codeBlocks(panel);
    expect(blocks.some((b) => b.startsWith('export '))).toBe(false);
    expect(blocks[0]).toBe(`agy mcp add --type http -H "Authorization: Bearer ${SECRET}" oshiete ${MCP()}`);
    expect(blocks[1]).toContain(`"Authorization": "Bearer ${SECRET}"`);
    expect(panel.textContent).toContain('コミットしないでください（キーが漏れます）');
  });

  test('コピーは、選んだ例の中身になる（export の行・コマンド・設定ファイル）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root, copied } = await mount(fetch, '#/keys');
    await submitCreate(root, user, '手元の PC');
    const panel = (await within(root).findByRole('dialog', { name: /を作りました/ })) as HTMLElement;
    await user.click(pickerOf(panel).getByRole('radio', { name: 'Codex' }));
    await user.click(within(panel).getByRole('button', { name: '「キーを環境変数に入れる」をコピー' }));
    await user.click(within(panel).getByRole('button', { name: '「追加のコマンド」をコピー' }));
    await user.click(within(panel).getByRole('button', { name: '「設定ファイルの例」をコピー' }));
    await waitFor(() => expect(copied).toHaveLength(3));
    expect(copied[0]).toBe(`export OSHIETE_KEY='${SECRET}'`);
    expect(copied[1]).toBe(`codex mcp add oshiete --url ${MCP()} --bearer-token-env-var OSHIETE_KEY`);
    expect(copied[2]).toBe(`[mcp_servers.oshiete]\nurl = "${MCP()}"\nbearer_token_env_var = "OSHIETE_KEY"\n`);
  });

  test('エージェントを選び替えたあとで閉じても、キーは、画面のどこにも残らない', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(create(), keysRoute());
    const { root } = await mount(fetch, '#/keys');
    await submitCreate(root, user, '手元の PC');
    const panel = (await within(root).findByRole('dialog', { name: /を作りました/ })) as HTMLElement;
    await user.click(pickerOf(panel).getByRole('radio', { name: 'agy' }));
    await user.click(within(panel).getByRole('button', { name: '閉じる' }));
    await user.click(within(panel).getByRole('button', { name: '閉じる（二度と表示されません）' }));
    expectNoSecrets();
  });
});

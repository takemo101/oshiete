// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { survey, XSS_TITLE } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const list = (...items: Record<string, unknown>[]) => route('GET', '/api/admin/surveys', json(items));

describe('一覧', () => {
  test('状態（公開中・参照のみ・期限切れ・閲覧禁止）・人数・鍵を出す', async () => {
    const { fetch } = fakeFetch(
      list(
        survey(),
        survey({ id: 'b', title: '参照', status: 'closed', effectiveStatus: 'closed', hasPassword: false }),
        survey({
          id: 'c',
          title: '期限',
          status: 'open',
          effectiveStatus: 'closed',
          expired: true,
          deadline: '2026-12-01T00:00:00.000Z',
        }),
        survey({ id: 'd', title: '禁止', status: 'hidden', effectiveStatus: 'hidden' }),
      ),
    );
    const { root } = await mount(fetch);
    const rows = within(root).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    expect(within(rows[0] as HTMLElement).getByText('公開中')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('パスワードあり')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('3 人')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('提出 2・途中 1')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('参照のみ')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('パスワードなし')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('期限切れ')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('2026-12-01', { exact: false })).toBeInTheDocument();
    expect(within(rows[3] as HTMLElement).getByText('閲覧禁止')).toBeInTheDocument();
  });

  test('すべての要求に X-Requested-With: oshiete を付ける', async () => {
    const { fetch, calls } = fakeFetch(list(survey()));
    await mount(fetch);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers['X-Requested-With']).toBe('oshiete');
  });

  test('題・ID に HTML があっても、要素にならない', async () => {
    const { fetch } = fakeFetch(list(survey({ title: XSS_TITLE, id: 'x' })));
    const { root } = await mount(fetch);
    expect(root.querySelector('img')).toBeNull();
    expect(within(root).getByRole('link', { name: XSS_TITLE })).toBeInTheDocument();
  });

  test('401 は、認証の案内を出す（理由は、サーバーの本文に頼らない）', async () => {
    const { fetch } = fakeFetch(route('GET', '/api/admin/surveys', json({ ok: false }, 401)));
    const { root } = await mount(fetch);
    expect(within(root).getByRole('alert')).toHaveTextContent('認証されていません');
  });

  test('応答の形が違うときは、形の違いを出す（空の一覧に見せない）', async () => {
    const { fetch } = fakeFetch(route('GET', '/api/admin/surveys', json([{ id: 1 }])));
    const { root } = await mount(fetch);
    expect(within(root).getByRole('alert')).toHaveTextContent('形が、想定と違います');
    expect(root.querySelector('table')).toBeNull();
  });
});

describe('削除（ID を打つまで押せない）', () => {
  test('ID を打つまで無効。打つと、?confirm=<id> で DELETE する', async () => {
    const user = userEvent.setup();
    let deleted = false;
    const { fetch, calls } = fakeFetch(
      route('DELETE', '/api/admin/surveys/cafe?confirm=cafe', () => {
        deleted = true;
        return json({ ok: true });
      }),
      (call) => (call.method === 'GET' ? json(deleted ? [] : [survey()]) : undefined),
    );
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: '削除' }));
    const submit = within(root).getByRole('button', { name: '削除する' });
    expect(submit).toBeDisabled();
    await user.type(within(root).getByRole('textbox'), 'caf');
    expect(submit).toBeDisabled();
    await user.type(within(root).getByRole('textbox'), 'e');
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(within(root).getByText(/まだ、アンケートがありません/)).toBeInTheDocument());
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del?.path).toBe('/api/admin/surveys/cafe?confirm=cafe');
    expect(del?.headers['X-Requested-With']).toBe('oshiete');
    expect(within(root).getByText('「カフェの感想」を削除しました。')).toBeInTheDocument();
  });

  test('Escape で閉じる。何も送らない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(list(survey()));
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: '削除' }));
    await user.keyboard('{Escape}');
    expect(root.querySelector('form')).toBeNull();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('サーバーが断ったら、理由を出して、一覧は残る', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route(
        'DELETE',
        '/api/admin/surveys/cafe?confirm=cafe',
        json({ ok: false, error: '削除できません', errors: ['削除できません'] }, 409),
      ),
      list(survey()),
    );
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: '削除' }));
    await user.type(within(root).getByRole('textbox'), 'cafe');
    await user.click(within(root).getByRole('button', { name: '削除する' }));
    expect(await within(root).findByRole('alert')).toHaveTextContent('削除できません');
    expect(within(root).getByRole('link', { name: 'カフェの感想' })).toBeInTheDocument();
  });
});

describe('公開の状態の切り替え', () => {
  test('参照のみ：一言つきで close を送る', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/close', json({ ok: true, status: 'closed' })),
      list(survey()),
    );
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: '公開の状態' }));
    await user.click(within(root).getByRole('radio', { name: /公開停止/ }));
    await user.type(within(root).getByRole('textbox', { name: /一言/ }), 'ご協力ありがとうございました');
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/close'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/close'))?.body).toEqual({ message: 'ご協力ありがとうございました' });
  });

  test('閲覧禁止：hide を送る', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/hide', json({ ok: true })),
      list(survey()),
    );
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: '公開の状態' }));
    await user.click(within(root).getByRole('radio', { name: /閲覧禁止/ }));
    expect(within(root).queryByRole('textbox', { name: /一言/ })).toBeNull();
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/hide'))).toBe(true));
  });

  test('公開に戻す：期限なしは null、変えないときは deadline を送らない', async () => {
    const user = userEvent.setup();
    const closed = survey({ status: 'closed', effectiveStatus: 'closed', deadline: '2026-12-31T09:00:00.000Z' });
    const { fetch, calls } = fakeFetch(route('POST', '/api/admin/surveys/cafe/open', json({ ok: true })), list(closed));
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: '公開の状態' }));
    await user.click(within(root).getByRole('radio', { name: /公開中/ }));
    await user.click(within(root).getByRole('checkbox', { name: '期限なし' }));
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/open'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/open'))?.body).toEqual({ deadline: null });
  });

  test('サーバーの失敗は、その場に出す', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/hide', json({ ok: false, error: 'だめです' }, 500)),
      list(survey()),
    );
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: '公開の状態' }));
    await user.click(within(root).getByRole('radio', { name: /閲覧禁止/ }));
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    expect(await within(root).findByRole('alert')).toHaveTextContent('だめです');
  });
});

describe('パスワードの変更（新しいパスワードは 1 回だけ）', () => {
  test('自動で作る：応答のパスワードを、コピーつきで 1 回だけ出す。再読み込みでは出ない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/password', json({ ok: true, password: 'Zx9-secret-pass' })),
      list(survey()),
    );
    const { root, copied } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: 'パスワード' }));
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    const field = await within(root).findByLabelText('パスワード（この 1 回だけ表示）');
    expect(field).toHaveValue('Zx9-secret-pass');
    expect(within(root).getByRole('note')).toHaveTextContent('もう表示できません');
    expect(calls.find((c) => c.path.endsWith('/password'))?.body).toEqual({});
    await user.click(within(root).getByRole('button', { name: 'パスワードをコピー' }));
    await waitFor(() => expect(copied).toEqual(['Zx9-secret-pass']));
    expect(await within(root).findByText('コピーしました')).toBeInTheDocument();
  });

  test('コピーできなかったときは、手でコピーするよう案内する', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/password', json({ ok: true, password: 'pw-1234' })),
      list(survey()),
    );
    const { root } = await mount(fetch, '#/', false);
    await user.click(within(root).getByRole('button', { name: 'パスワード' }));
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    await user.click(await within(root).findByRole('button', { name: 'パスワードをコピー' }));
    expect(await within(root).findByText(/手でコピーしてください/)).toBeInTheDocument();
  });

  test('自分で決める（空欄は送らない）・パスワードなし', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/password', json({ ok: true })),
      list(survey()),
    );
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: 'パスワード' }));
    await user.click(within(root).getByRole('radio', { name: /自分で決める/ }));
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    expect(within(root).getByRole('alert')).toHaveTextContent('パスワードを入れてください');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    await user.type(within(root).getByRole('textbox', { name: '新しいパスワード' }), 'my-own-pass');
    await user.click(within(root).getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ password: 'my-own-pass' });
    // 決めたパスワードは、画面に戻さない
    expect(screen.queryByDisplayValue('my-own-pass')).toBeNull();
  });
});

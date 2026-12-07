// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { survey } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const list = (...items: Record<string, unknown>[]) => route('GET', '/api/admin/surveys', json(items));
const statusForm = (root: HTMLElement) => within(within(root).getByRole('form', { name: /の公開の状態/ }));
const passwordForm = (root: HTMLElement) => within(within(root).getByRole('form', { name: /のパスワード/ }));

describe('公開の状態の切り替え', () => {
  test('参照のみ：一言つきで close を送る', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/close', json({ ok: true, status: 'closed' })),
      list(survey()),
    );
    const { root } = await mount(fetch, '#/s/cafe/settings');
    const form = statusForm(root);
    await user.click(form.getByRole('radio', { name: /公開停止/ }));
    await user.type(form.getByRole('textbox', { name: /一言/ }), 'ご協力ありがとうございました');
    await user.click(form.getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/close'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/close'))?.body).toEqual({ message: 'ご協力ありがとうございました' });
    expect(await within(root).findByText(/公開の状態を、「公開停止（参照のみ）」にしました/)).toBeInTheDocument();
  });

  test('選んだ状態の意味を、1 行で出す', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(list(survey()));
    const { root } = await mount(fetch, '#/s/cafe/settings');
    const form = statusForm(root);
    expect(form.getByText(/答えて、提出できます/)).toBeInTheDocument();
    await user.click(form.getByRole('radio', { name: /閲覧禁止/ }));
    expect(form.getByText(/入れません/)).toBeInTheDocument();
  });

  test('閲覧禁止：hide を送る', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/hide', json({ ok: true })),
      list(survey()),
    );
    const { root } = await mount(fetch, '#/s/cafe/settings');
    const form = statusForm(root);
    await user.click(form.getByRole('radio', { name: /閲覧禁止/ }));
    expect(form.queryByRole('textbox', { name: /一言/ })).toBeNull();
    await user.click(form.getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/hide'))).toBe(true));
  });

  test('公開に戻す：期限なしは null', async () => {
    const user = userEvent.setup();
    const closed = survey({ status: 'closed', effectiveStatus: 'closed', deadline: '2026-12-31T09:00:00.000Z' });
    const { fetch, calls } = fakeFetch(route('POST', '/api/admin/surveys/cafe/open', json({ ok: true })), list(closed));
    const { root } = await mount(fetch, '#/s/cafe/settings');
    const form = statusForm(root);
    await user.click(form.getByRole('radio', { name: /公開中/ }));
    await user.click(form.getByRole('checkbox', { name: '期限なし' }));
    await user.click(form.getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/open'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/open'))?.body).toEqual({ deadline: null });
  });

  test('サーバーの失敗は、その場に出す', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/hide', json({ ok: false, error: 'だめです' }, 500)),
      list(survey()),
    );
    const { root } = await mount(fetch, '#/s/cafe/settings');
    const form = statusForm(root);
    await user.click(form.getByRole('radio', { name: /閲覧禁止/ }));
    await user.click(form.getByRole('button', { name: '変更する' }));
    expect(await within(root).findByRole('alert')).toHaveTextContent('だめです');
  });
});

describe('パスワードの変更（新しいパスワードは 1 回だけ）', () => {
  test('自動で作る：応答のパスワードを、コピーつきで 1 回だけ出す', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/password', json({ ok: true, password: 'Zx9-secret-pass' })),
      list(survey()),
    );
    const { root, copied, app } = await mount(fetch, '#/s/cafe/settings');
    await user.click(passwordForm(root).getByRole('button', { name: '変更する' }));
    const dialog = within(await within(root).findByRole('dialog', { name: /パスワードを変えました/ }));
    expect(dialog.getByLabelText('パスワード（この 1 回だけ表示）')).toHaveValue('Zx9-secret-pass');
    expect(dialog.getByRole('note')).toHaveTextContent('二度と表示されません');
    expect(calls.find((c) => c.path.endsWith('/password'))?.body).toEqual({});
    await user.click(dialog.getByRole('button', { name: 'パスワードをコピー' }));
    await waitFor(() => expect(copied).toEqual(['Zx9-secret-pass']));
    expect(await dialog.findByText('パスワードをコピーしました')).toBeInTheDocument();
    // コピー済みなので、確認なしで閉じられる。フォーカスは、変更のボタンへ
    await user.click(dialog.getByRole('button', { name: '閉じる' }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(passwordForm(root).getByRole('button', { name: '変更する' })).toHaveFocus();
    expect(document.body.textContent).not.toContain('Zx9-secret-pass');

    // 画面を離れて戻っても、パスワードは出ない
    window.location.hash = '#/';
    await new Promise((r) => setTimeout(r, 0));
    await app.ready();
    window.location.hash = '#/s/cafe/settings';
    await new Promise((r) => setTimeout(r, 0));
    await app.ready();
    expect(document.body.textContent).not.toContain('Zx9-secret-pass');
  });

  test('コピーできなかったときは、手でコピーするよう案内する', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/password', json({ ok: true, password: 'pw-1234' })),
      list(survey()),
    );
    const { root } = await mount(fetch, '#/s/cafe/settings', false);
    await user.click(passwordForm(root).getByRole('button', { name: '変更する' }));
    await user.click(await within(root).findByRole('button', { name: 'パスワードをコピー' }));
    expect(await within(root).findByText(/手でコピーしてください/)).toBeInTheDocument();
  });

  test('自分で決める（空欄は送らない）・決めたパスワードは、画面に戻さない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/password', json({ ok: true })),
      list(survey()),
    );
    const { root } = await mount(fetch, '#/s/cafe/settings');
    const form = passwordForm(root);
    await user.click(form.getByRole('radio', { name: /自分で決める/ }));
    await user.click(form.getByRole('button', { name: '変更する' }));
    expect(within(root).getByRole('alert')).toHaveTextContent('パスワードを入れてください');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    await user.type(form.getByRole('textbox', { name: '新しいパスワード' }), 'my-own-pass');
    await user.click(form.getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ password: 'my-own-pass' });
    expect(screen.queryByDisplayValue('my-own-pass')).not.toBeInTheDocument();
  });
});

describe('書き出し', () => {
  test('「書き出し」のカード：定義（JSON）と HTML の保存リンクと、それぞれの中身の説明', async () => {
    const { fetch, calls } = fakeFetch(list(survey()));
    const { root } = await mount(fetch, '#/s/cafe/settings');
    const heading = within(root).getByRole('heading', { name: '書き出し' });
    const card = within(heading.closest('section') ?? root);
    const json = card.getByRole('link', { name: '定義（JSON）をダウンロード' });
    expect(json).toHaveAttribute('href', '/api/admin/surveys/cafe/definition');
    expect(json).toHaveAttribute('download', 'cafe.survey.json');
    expect(card.getByText('intent を含む管理者用の全体です。')).toBeInTheDocument();
    const html = card.getByRole('link', { name: 'HTML（オフライン用）をダウンロード' });
    expect(html).toHaveAttribute('href', '/api/admin/surveys/cafe/html');
    expect(html).toHaveAttribute('download', 'cafe.html');
    expect(card.getByText('そのまま渡せる単体の HTML です（intent は含みません）。')).toBeInTheDocument();
    expect(calls.every((c) => c.method === 'GET' && c.path === '/api/admin/surveys')).toBe(true); // リンクは、読み込みの時に取りに行かない
  });
});

describe('設定の削除', () => {
  test('ID を打つまで押せない。削除したら、一覧に戻る', async () => {
    const user = userEvent.setup();
    let deleted = false;
    const { fetch, calls } = fakeFetch(
      route('DELETE', '/api/admin/surveys/cafe?confirm=cafe', () => {
        deleted = true;
        return json({ ok: true });
      }),
      (call) => (call.method === 'GET' ? json(deleted ? [] : [survey()]) : undefined),
    );
    const { root, app } = await mount(fetch, '#/s/cafe/settings');
    await user.click(within(root).getByRole('button', { name: /このアンケートを削除/ }));
    const form = within(await within(root).findByRole('dialog', { name: /を削除する/ }));
    const submit = form.getByRole('button', { name: '削除する' });
    expect(form.getByRole('textbox')).toHaveFocus(); // 入力欄があるときは、入力欄から
    expect(submit).toBeDisabled();
    await user.type(form.getByRole('textbox'), 'caf');
    expect(submit).toBeDisabled();
    await user.keyboard('{Enter}'); // 不一致では、Enter でも実行されない
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
    await user.type(form.getByRole('textbox'), 'e');
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(window.location.hash).toBe('#/'));
    await app.ready();
    expect(calls.find((c) => c.method === 'DELETE')?.headers['X-Requested-With']).toBe('oshiete');
    expect(await within(root).findByText('「カフェの感想」を削除しました。')).toBeInTheDocument();
  });
});

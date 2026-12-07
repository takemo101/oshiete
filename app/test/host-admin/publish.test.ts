// @vitest-environment jsdom
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { survey } from './fixtures';
import { type Call, fakeFetch, goto, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const definition = { id: 'cafe', title: 'カフェの感想', questions: [{ id: 'q1', type: 'text', title: 'ご意見' }] };
const file = (text: string, name = 'survey.json'): File => new File([text], name, { type: 'application/json' });
const putOf = (calls: readonly Call[]): Call | undefined => calls.find((c) => c.method === 'PUT');
const listRoute = route('GET', '/api/admin/surveys', json([survey()]));

async function chooseFile(root: HTMLElement, text: string): Promise<void> {
  const user = userEvent.setup();
  await user.upload(within(root).getByLabelText(/アンケートの JSON/), file(text));
}

describe('公開', () => {
  test('JSON でないファイルは、理由を出して、公開できない', async () => {
    const { fetch, calls } = fakeFetch(listRoute);
    const { root } = await mount(fetch, '#/publish');
    await chooseFile(root, '{ これは JSON ではない');
    expect(await within(root).findByRole('alert')).toHaveTextContent('JSON として読めません');
    expect(within(root).getByRole('button', { name: '公開する' })).toBeDisabled();
    expect(calls).toEqual([]);
  });

  test('id のない JSON は断る', async () => {
    const { fetch } = fakeFetch(listRoute);
    const { root } = await mount(fetch, '#/publish');
    await chooseFile(root, JSON.stringify({ title: 'x' }));
    expect(await within(root).findByRole('alert')).toHaveTextContent('「id」がありません');
  });

  test('自動のパスワード：定義・モード・期限を PUT して、パスワードを 1 回だけ出す', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route(
        'PUT',
        '/api/admin/surveys/cafe',
        json({ ok: true, url: 'https://x.example/s/cafe', hash: 'h1', created: true, password: 'Gen-4242-pass' }),
      ),
      listRoute,
    );
    const { root, app, copied } = await mount(fetch, '#/publish');
    await chooseFile(root, JSON.stringify(definition));
    await within(root).findByText('読み込みました：', { exact: false });
    await user.type(within(root).getByLabelText(/締め切り/), '2026-12-31T18:00');
    await user.click(within(root).getByRole('button', { name: '公開する' }));
    const url = await within(root).findByLabelText('回答者の URL');
    expect(url).toHaveValue('https://x.example/s/cafe');
    const dialog = within(await within(root).findByRole('dialog', { name: /パスワードを作りました/ }));
    expect(dialog.getByLabelText('パスワード（この 1 回だけ表示）')).toHaveValue('Gen-4242-pass');
    expect(dialog.getByRole('note')).toHaveTextContent('二度と表示されません');
    const put = putOf(calls);
    expect(put?.path).toBe('/api/admin/surveys/cafe');
    expect(put?.headers['X-Requested-With']).toBe('oshiete');
    expect(put?.body).toEqual({
      survey: definition,
      share: 'distribute',
      deadline: new Date('2026-12-31T18:00').toISOString(),
    });
    await user.click(within(root).getByRole('button', { name: 'URL をコピー' }));
    await waitFor(() => expect(copied).toEqual(['https://x.example/s/cafe']));
    // パスワードをコピーしていないので、閉じるときは確認する（コピー済みなら、確認なし）
    await user.click(dialog.getByRole('button', { name: '閉じる' }));
    expect(dialog.getByRole('group', { name: '閉じる前の確認' })).toHaveTextContent('二度と表示されません');
    await user.click(dialog.getByRole('button', { name: '戻る' }));
    await user.click(dialog.getByRole('button', { name: 'パスワードをコピー' }));
    await user.click(dialog.getByRole('button', { name: '閉じる' }));
    expect(root.querySelector('dialog')).toBeNull();

    // 画面を離れると、パスワードは、どこにも残らない
    await goto(app, '#/');
    expect(document.body.textContent).not.toContain('Gen-4242-pass');
    await goto(app, '#/publish');
    expect(document.body.textContent).not.toContain('Gen-4242-pass');
    expect(document.body.querySelector('input[value="Gen-4242-pass"]')).toBeNull();
  });

  test('共同回答・パスワードなし', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route(
        'PUT',
        '/api/admin/surveys/cafe',
        json({ ok: true, url: 'https://x.example/s/cafe', hash: 'h1', created: true }),
      ),
      listRoute,
    );
    const { root } = await mount(fetch, '#/publish');
    await chooseFile(root, JSON.stringify(definition));
    await within(root).findByText('読み込みました：', { exact: false });
    await user.click(within(root).getByRole('radio', { name: /共同回答/ }));
    await user.click(within(root).getByRole('radio', { name: /パスワードなし/ }));
    await user.click(within(root).getByRole('button', { name: '公開する' }));
    await within(root).findByLabelText('回答者の URL');
    expect(within(root).queryByLabelText('パスワード（この 1 回だけ表示）')).toBeNull();
    expect(putOf(calls)?.body).toEqual({ survey: definition, share: 'collaborate', noPassword: true });
  });

  test('409：サーバーの理由を出して、「上書きする（force）」で ?force=1 に再送する', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route(
        'PUT',
        '/api/admin/surveys/cafe',
        json(
          {
            ok: false,
            error: '回答のあるアンケートの定義が変わります',
            errors: ['回答のあるアンケートの定義が変わります'],
          },
          409,
        ),
      ),
      route(
        'PUT',
        '/api/admin/surveys/cafe?force=1',
        json({ ok: true, url: 'https://x.example/s/cafe', hash: 'h2', created: false }),
      ),
      listRoute,
    );
    const { root } = await mount(fetch, '#/publish');
    await chooseFile(root, JSON.stringify(definition));
    await within(root).findByText('読み込みました：', { exact: false });
    await user.click(within(root).getByRole('button', { name: '公開する' }));
    expect(await within(root).findByRole('alert')).toHaveTextContent('回答のあるアンケートの定義が変わります');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    await user.click(within(root).getByRole('button', { name: '上書きする（force）' }));
    expect(await within(root).findByText('「カフェの感想」を更新しました')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual([
      '/api/admin/surveys/cafe',
      '/api/admin/surveys/cafe?force=1',
    ]);
  });

  test('409 以外の失敗には、force を出さない', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route(
        'PUT',
        '/api/admin/surveys/cafe',
        json({ ok: false, error: '定義が不正です', errors: ['q1: 型が不明', 'q2: 題がない'] }, 400),
      ),
      listRoute,
    );
    const { root } = await mount(fetch, '#/publish');
    await chooseFile(root, JSON.stringify(definition));
    await within(root).findByText('読み込みました：', { exact: false });
    await user.click(within(root).getByRole('button', { name: '公開する' }));
    const alert = await within(root).findByRole('alert');
    expect(alert).toHaveTextContent('q1: 型が不明');
    expect(alert).toHaveTextContent('q2: 題がない');
    expect(within(root).queryByRole('button', { name: /force/ })).toBeNull();
  });

  test('パスワードを「自分で決める」で空なら、送らない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(listRoute);
    const { root } = await mount(fetch, '#/publish');
    await chooseFile(root, JSON.stringify(definition));
    await within(root).findByText('読み込みました：', { exact: false });
    await user.click(within(root).getByRole('radio', { name: /自分で決める/ }));
    await user.click(within(root).getByRole('button', { name: '公開する' }));
    expect(within(root).getByRole('alert')).toHaveTextContent('パスワードを入れてください');
    expect(putOf(calls)).toBeUndefined();
  });
});

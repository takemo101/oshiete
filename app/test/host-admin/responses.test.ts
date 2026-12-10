// @vitest-environment jsdom
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { responses, survey } from './fixtures';
import { fakeFetch, goto, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

describe('回答一覧', () => {
  test('rid・状態・更新を出す。見るで、読める文字の回答になる（HTML は文字のまま）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route('GET', '/api/admin/surveys/cafe/responses', json(responses)),
    );
    const { root, app } = await mount(fetch, '#/s/cafe/responses');
    const rows = [...root.querySelectorAll<HTMLElement>('.response-row')];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('ab12cd34');
    expect(rows[0]).toHaveTextContent('提出済み');
    expect(rows[1]).toHaveTextContent('途中');
    await user.click(within(rows[0] as HTMLElement).getByRole('link', { name: '見る' }));
    await app.ready();
    await waitFor(() => expect(window.location.hash).toBe('#/s/cafe/responses/ab12cd34'));
    await within(root).findByRole('heading', { name: '回答 ab12cd34' });
    expect(root.querySelector('img, u, i')).toBeNull();
    expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(root.textContent).toContain('<u>補足</u>');
    expect(root.textContent).toContain('<i>匿名</i>');
    expect(within(root).getByText('未回答')).toBeInTheDocument();
  });

  test('削除：確認してから DELETE して、一覧に戻る', async () => {
    const user = userEvent.setup();
    let removed = false;
    const { fetch, calls } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route('DELETE', '/api/admin/surveys/cafe/responses/ab12cd34', () => {
        removed = true;
        return json({ ok: true });
      }),
      (call) =>
        call.method === 'GET' && call.path === '/api/admin/surveys/cafe/responses'
          ? json({ ...responses, responses: removed ? responses.responses.slice(1) : responses.responses })
          : undefined,
    );
    const { root, app } = await mount(fetch, '#/s/cafe/responses');
    await user.click(within(root).getAllByRole('button', { name: '削除' })[0] as HTMLElement);
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
    await user.click(within(root).getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(root.querySelectorAll('.response-row')).toHaveLength(1));
    await app.ready();
    expect(calls.find((c) => c.method === 'DELETE')?.headers['X-Requested-With']).toBe('oshiete');
    expect(within(root).getByText('回答 ab12cd34 を削除しました。')).toBeInTheDocument();
  });

  test('詳細からの「削除」も、確認が先', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route('GET', '/api/admin/surveys/cafe/responses', json(responses)),
    );
    const { root, app } = await mount(fetch, '#/s/cafe/responses');
    await goto(app, '#/s/cafe/responses/ef56ab78');
    await user.click(within(root).getByRole('button', { name: 'この回答を削除' }));
    const dialog = within(await within(root).findByRole('dialog', { name: /を削除する/ }));
    expect(dialog.getByRole('button', { name: 'やめる' })).toHaveFocus();
    await user.click(dialog.getByRole('button', { name: 'やめる' }));
    expect(root.querySelectorAll('dialog')).toHaveLength(1); // 詳細は、開いたまま
    expect(within(root).getByRole('button', { name: 'この回答を削除' })).toHaveFocus();
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
  });

  test('ない rid は、見つからないと言う', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route('GET', '/api/admin/surveys/cafe/responses', json(responses)),
    );
    const { root } = await mount(fetch, '#/s/cafe/responses/zzzzzzzz');
    expect(within(root).getByText(/見つかりません/)).toBeInTheDocument();
  });
});

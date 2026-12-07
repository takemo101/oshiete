// @vitest-environment jsdom
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { survey, XSS_TITLE } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const list = (...items: Record<string, unknown>[]) => route('GET', '/api/admin/surveys', json(items));

describe('一覧', () => {
  test('状態（公開中・参照のみ・期限切れ・閲覧禁止）・提出の数・鍵を、カードに出す', async () => {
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
    const cards = [...root.querySelectorAll<HTMLElement>('[data-survey]')];
    expect(cards.map((c) => c.dataset.survey)).toEqual(['cafe', 'b', 'c', 'd']);
    const [open, closed, expired, hidden] = cards.map((c) => within(c));
    expect(open?.getByText('公開中')).toBeInTheDocument();
    expect(open?.getByText('パスワードあり')).toBeInTheDocument();
    expect(open?.getByText('2 / 3 人')).toBeInTheDocument();
    expect(open?.getByRole('img', { name: /提出 2 人・途中 1 人/ })).toBeInTheDocument();
    expect(closed?.getByText('参照のみ')).toBeInTheDocument();
    expect(closed?.getByText('パスワードなし')).toBeInTheDocument();
    expect(expired?.getByText('期限切れ')).toBeInTheDocument();
    expect(expired?.getByText(/2026-12-01/)).toBeInTheDocument();
    expect(expired?.getByText(/期限が過ぎました/)).toBeInTheDocument();
    expect(hidden?.getByText('閲覧禁止')).toBeInTheDocument();
  });

  test('公開中を先に、閲覧禁止を最後に並べる', async () => {
    const { fetch } = fakeFetch(
      list(
        survey({ id: 'h', status: 'hidden', effectiveStatus: 'hidden', updatedAt: '2026-12-09T00:00:00.000Z' }),
        survey({ id: 'o1', updatedAt: '2026-12-01T00:00:00.000Z' }),
        survey({ id: 'o2', updatedAt: '2026-12-05T00:00:00.000Z' }),
      ),
    );
    const { root } = await mount(fetch);
    expect([...root.querySelectorAll<HTMLElement>('[data-survey]')].map((c) => c.dataset.survey)).toEqual([
      'o2',
      'o1',
      'h',
    ]);
  });

  test('アンケートがないときは、次の一手（公開する）を出す', async () => {
    const { fetch } = fakeFetch(list());
    const { root } = await mount(fetch);
    expect(within(root).getByText('まだ、アンケートがありません')).toBeInTheDocument();
    expect(within(root).getByRole('link', { name: /アンケートを公開する/ })).toHaveAttribute('href', '#/publish');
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

  test('失敗したら、理由と「もう一度読み込む」を出す。押すと読み直す', async () => {
    const user = userEvent.setup();
    let ok = false;
    const { fetch, calls } = fakeFetch((call) =>
      call.path === '/api/admin/surveys'
        ? ok
          ? json([survey()])
          : json({ ok: false, error: '混み合っています' }, 503)
        : undefined,
    );
    const { root } = await mount(fetch);
    expect(within(root).getByRole('alert')).toHaveTextContent('混み合っています');
    ok = true;
    await user.click(within(root).getByRole('button', { name: 'もう一度読み込む' }));
    expect(await within(root).findByRole('link', { name: 'カフェの感想' })).toBeInTheDocument();
    expect(calls).toHaveLength(2);
  });

  test('応答の形が違うときは、形の違いを出す（空の一覧に見せない）', async () => {
    const { fetch } = fakeFetch(route('GET', '/api/admin/surveys', json([{ id: 1 }])));
    const { root } = await mount(fetch);
    expect(within(root).getByRole('alert')).toHaveTextContent('形が、想定と違います');
    expect(root.querySelector('[data-survey]')).toBeNull();
  });
});

describe('「…」のメニュー', () => {
  test('キーボードで開いて、矢印で動いて、Escape で閉じる（ボタンに戻る）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(list(survey()));
    const { root } = await mount(fetch);
    const button = within(root).getByRole('button', { name: /そのほかの操作/ });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    await user.keyboard('{ArrowDown}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const items = within(root).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual([
      '回答一覧',
      '設定（公開の状態・パスワード）',
      '定義（JSON）をダウンロード',
      'HTML（オフライン用）をダウンロード',
      '削除…',
    ]);
    expect(items[0]).toHaveFocus();
    await user.keyboard('{End}');
    expect(items[4]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  test('外をクリックすると閉じる', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(list(survey()));
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: /そのほかの操作/ }));
    await user.click(document.body);
    expect(within(root).getByRole('button', { name: /そのほかの操作/ })).toHaveAttribute('aria-expanded', 'false');
  });

  test('書き出し：定義（JSON）と HTML は、同じオリジンの <a download>（取得は、ブラウザに任せる）', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(list(survey()));
    const { root } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: /そのほかの操作/ }));
    const json = within(root).getByRole('menuitem', { name: '定義（JSON）をダウンロード' });
    const html = within(root).getByRole('menuitem', { name: 'HTML（オフライン用）をダウンロード' });
    expect(json.tagName).toBe('A');
    expect(json).toHaveAttribute('href', '/api/admin/surveys/cafe/definition');
    expect(json).toHaveAttribute('download', 'cafe.survey.json');
    expect(html.tagName).toBe('A');
    expect(html).toHaveAttribute('href', '/api/admin/surveys/cafe/html');
    expect(html).toHaveAttribute('download', 'cafe.html');
    expect(calls.map((c) => c.path)).toEqual(['/api/admin/surveys']);
  });
});

const openDelete = async (root: HTMLElement, user: ReturnType<typeof userEvent.setup>): Promise<void> => {
  await user.click(within(root).getByRole('button', { name: /そのほかの操作/ }));
  await user.click(within(root).getByRole('menuitem', { name: /削除/ }));
};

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
    await openDelete(root, user);
    const dialog = within(await within(root).findByRole('dialog', { name: /を削除する/ }));
    const submit = dialog.getByRole('button', { name: '削除する' });
    expect(dialog.getByRole('textbox')).toHaveFocus(); // 入力欄から
    expect(submit).toBeDisabled();
    await user.type(dialog.getByRole('textbox'), 'caf');
    expect(submit).toBeDisabled();
    await user.type(dialog.getByRole('textbox'), 'e');
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(within(root).getByText(/まだ、アンケートがありません/)).toBeInTheDocument());
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del?.path).toBe('/api/admin/surveys/cafe?confirm=cafe');
    expect(del?.headers['X-Requested-With']).toBe('oshiete');
    expect(within(root).getByText('「カフェの感想」を削除しました。')).toBeInTheDocument();
  });

  test('Esc・背景・「やめる」で、何も送らずに閉じる。フォーカスは、「…」のボタンに戻る', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(list(survey()));
    const { root } = await mount(fetch);
    const menu = within(root).getByRole('button', { name: /そのほかの操作/ });
    await openDelete(root, user);
    root.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(menu).toHaveFocus();
    await openDelete(root, user);
    await user.click(root.querySelector('dialog') as HTMLElement);
    expect(root.querySelector('dialog')).toBeNull();
    await openDelete(root, user);
    await user.click(within(root).getByRole('button', { name: 'やめる' }));
    expect(root.querySelector('dialog')).toBeNull();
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
    await openDelete(root, user);
    await user.type(within(root).getByRole('textbox'), 'cafe');
    await user.click(within(root).getByRole('button', { name: '削除する' }));
    expect(await within(root).findByRole('alert')).toHaveTextContent('削除できません');
    expect(root.querySelector('dialog')).not.toBeNull(); // 失敗しても、閉じない
    expect(within(root).getByRole('link', { name: 'カフェの感想' })).toBeInTheDocument();
  });
});

describe('URL のコピー', () => {
  test('回答用の URL（このオリジンの /s/<id>）をコピーして、短く知らせる', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(list(survey({ id: 'a b' })));
    const { root, copied } = await mount(fetch);
    await user.click(within(root).getByRole('button', { name: 'URL をコピー' }));
    await waitFor(() => expect(copied).toEqual([`${window.location.origin}/s/a%20b`]));
    expect(await within(root).findByText('回答用の URL をコピーしました')).toBeInTheDocument();
  });

  test('コピーできなかったときは、URL を知らせに出す', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(list(survey()));
    const { root } = await mount(fetch, '#/', false);
    await user.click(within(root).getByRole('button', { name: 'URL をコピー' }));
    expect(await within(root).findByText(/コピーできませんでした。URL：.*\/s\/cafe/)).toBeInTheDocument();
  });
});

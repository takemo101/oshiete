// @vitest-environment jsdom
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { apiKey, INVITEES, inviteSurvey, SECRET, URL_A, URL_B } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

const CREATED = {
  key: apiKey({ id: 'key_new', name: '手元の PC', prefix: 'osk_NewKey', status: undefined }),
  secret: SECRET,
};
const ISSUED = [
  { id: 'inv_e', name: '田中 次郎', url: URL_A, expiresAt: null },
  { id: 'inv_f', name: '伊藤 恵', url: URL_B, expiresAt: null },
];

function noSecrets(): void {
  expect(document.body.innerHTML).not.toContain('SECRET');
  for (const input of document.querySelectorAll('input, textarea')) {
    expect((input as HTMLInputElement).value).not.toContain('SECRET');
  }
}

async function createKey(user: ReturnType<typeof userEvent.setup>) {
  const { fetch } = fakeFetch(
    route('POST', '/api/admin/keys', json(CREATED, 201)),
    route('GET', '/api/admin/keys', json({ keys: [] })),
  );
  const mounted = await mount(fetch, '#/keys');
  await user.type(within(mounted.root).getByRole('textbox', { name: /キーの名前/ }), '手元の PC');
  const create = within(mounted.root).getByRole('button', { name: 'API キーを作る' });
  await user.click(create);
  const dialog = await within(mounted.root).findByRole('dialog', { name: /を作りました/ });
  return { ...mounted, dialog, create };
}

async function addInvites(user: ReturnType<typeof userEvent.setup>) {
  const { fetch } = fakeFetch(
    route('POST', '/api/admin/surveys/voice/invites', json({ invites: ISSUED }, 201)),
    route('GET', '/api/admin/surveys', json([inviteSurvey()])),
    route('GET', '/api/admin/surveys/voice/invites', json({ invites: INVITEES })),
  );
  const mounted = await mount(fetch, '#/s/voice/invites');
  await user.click(within(mounted.root).getByRole('textbox', { name: /招待する人の名前/ }));
  await user.paste('田中 次郎\n伊藤 恵');
  const add = within(mounted.root).getByRole('button', { name: '招待者を追加（2 人）' });
  await user.click(add);
  const dialog = await within(mounted.root).findByRole('dialog', { name: /招待 URL/ });
  return { ...mounted, dialog, add };
}

describe('API キーのモーダル', () => {
  test('作成すると、モーダル（aria-modal・題つき）が開き、秘密・警告・接続の例が出る。フォーカスは「閉じる」', async () => {
    const user = userEvent.setup();
    const { dialog, root } = await createKey(user);
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('open');
    const d = within(dialog);
    expect(d.getByRole('heading', { name: /API キー「手元の PC」を作りました/ })).toBeInTheDocument();
    expect(d.getByLabelText('API キー（この 1 回だけ表示）')).toHaveValue(SECRET);
    expect(d.getByRole('note')).toHaveTextContent('二度と表示されません');
    expect(d.getByRole('group', { name: '接続するエージェント' })).toBeInTheDocument();
    expect(d.getByRole('button', { name: '閉じる' })).toHaveFocus();
    // 一覧・フォームは、ページに残る
    expect(within(root).getByRole('form', { name: 'API キーを作る' })).toBeInTheDocument();
  });

  test('[閉じる] → 確認（フォーカスは「戻る」）→ 戻るで残る → 閉じる（二度と…）で閉じる。DOM に秘密が残らない。フォーカスは作成ボタンへ', async () => {
    const user = userEvent.setup();
    const { dialog, create } = await createKey(user);
    const d = within(dialog);
    await user.click(d.getByRole('button', { name: '閉じる' }));
    const confirm = d.getByRole('group', { name: '閉じる前の確認' });
    expect(confirm).toBeVisible();
    expect(confirm).toHaveTextContent('二度と表示されません');
    expect(d.getByRole('button', { name: '戻る' })).toHaveFocus();
    await user.click(d.getByRole('button', { name: '戻る' }));
    expect(dialog).toBeInTheDocument();
    expect(d.getByLabelText('API キー（この 1 回だけ表示）')).toHaveValue(SECRET);
    expect(d.getByRole('button', { name: '閉じる' })).toHaveFocus();
    await user.click(d.getByRole('button', { name: '閉じる' }));
    await user.click(d.getByRole('button', { name: '閉じる（二度と表示されません）' }));
    expect(dialog).not.toBeInTheDocument();
    expect(document.querySelector('dialog')).toBeNull();
    noSecrets();
    expect(create).toHaveFocus();
  });

  test('Esc・背景のクリックは、すぐには閉じず、確認になる。確認中の Esc は、戻る', async () => {
    const user = userEvent.setup();
    const { dialog } = await createKey(user);
    const d = within(dialog);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog).toBeInTheDocument();
    expect(d.getByRole('group', { name: '閉じる前の確認' })).toBeVisible();
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(d.queryByRole('group', { name: '閉じる前の確認' })).toBeNull();
    expect(d.getByRole('button', { name: '閉じる' })).toHaveFocus();
    await user.click(dialog); // 背景（dialog 自身）
    expect(dialog).toBeInTheDocument();
    expect(d.getByRole('group', { name: '閉じる前の確認' })).toBeVisible();
    // 中身のクリックでは、確認にならない
    await user.click(d.getByRole('button', { name: '戻る' }));
    await user.click(d.getByLabelText('API キー（この 1 回だけ表示）'));
    expect(d.queryByRole('group', { name: '閉じる前の確認' })).toBeNull();
  });

  test('キーをコピー済みなら、確認なしで閉じられる（済みの印が出る）。秘密は残らない', async () => {
    const user = userEvent.setup();
    const { dialog, copied } = await createKey(user);
    const d = within(dialog);
    expect(d.queryByText('コピー・保存済み')).toBeNull();
    await user.click(d.getByRole('button', { name: 'キーをコピー' }));
    await waitFor(() => expect(copied).toEqual([SECRET]));
    expect(await d.findByText('コピー・保存済み')).toBeInTheDocument();
    await user.click(d.getByRole('button', { name: '閉じる' }));
    expect(dialog).not.toBeInTheDocument();
    noSecrets();
  });

  test('保存でも、済みになる。コピーに失敗したときは、済みにならない', async () => {
    const user = userEvent.setup();
    const saved = await createKey(user);
    await user.click(within(saved.dialog).getByRole('button', { name: 'ファイルとして保存' }));
    expect(await within(saved.dialog).findByText('コピー・保存済み')).toBeInTheDocument();

    const failing = fakeFetch(
      route('POST', '/api/admin/keys', json(CREATED, 201)),
      route('GET', '/api/admin/keys', json({ keys: [] })),
    );
    const m = await mount(failing.fetch, '#/keys', false);
    await user.type(within(m.root).getByRole('textbox', { name: /キーの名前/ }), 'x');
    await user.click(within(m.root).getByRole('button', { name: 'API キーを作る' }));
    const dialog = await within(m.root).findByRole('dialog', { name: /を作りました/ });
    await user.click(within(dialog).getByRole('button', { name: 'キーをコピー' }));
    expect(await within(dialog).findByText(/コピーできませんでした/)).toBeInTheDocument();
    expect(within(dialog).queryByText('コピー・保存済み')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(within(dialog).getByRole('group', { name: '閉じる前の確認' })).toBeVisible();
  });
});

describe('招待 URL のモーダル', () => {
  test('追加すると、モーダルが開く（名前と URL の一覧・すべてコピー・保存・閉じる）', async () => {
    const user = userEvent.setup();
    const { dialog } = await addInvites(user);
    const d = within(dialog);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(d.getByLabelText('田中 次郎 の URL')).toHaveValue(URL_A);
    expect(d.getByRole('button', { name: 'すべてコピー（名前と URL）' })).toBeInTheDocument();
    expect(d.getByRole('button', { name: 'ファイルとして保存' })).toBeInTheDocument();
    expect(d.getByRole('button', { name: '閉じる' })).toHaveFocus();
  });

  test('[閉じる]・Esc・背景は確認になる。戻るで残り、閉じると DOM に URL が残らず、フォーカスは名前の欄へ', async () => {
    const user = userEvent.setup();
    const { dialog, root } = await addInvites(user);
    const d = within(dialog);
    await user.click(d.getByRole('button', { name: '閉じる' }));
    expect(d.getByRole('button', { name: '戻る' })).toHaveFocus();
    await user.click(d.getByRole('button', { name: '戻る' }));
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog).toBeInTheDocument();
    expect(d.getByRole('group', { name: '閉じる前の確認' })).toBeVisible();
    await user.click(d.getByRole('button', { name: '戻る' }));
    await user.click(dialog);
    expect(d.getByRole('group', { name: '閉じる前の確認' })).toBeVisible();
    await user.click(d.getByRole('button', { name: '閉じる（二度と表示されません）' }));
    expect(document.querySelector('dialog')).toBeNull();
    noSecrets();
    // 追加ボタンは、名前の欄が空になって無効：フォーカスは、名前の欄に戻る
    expect(within(root).getByRole('textbox', { name: /招待する人の名前/ })).toHaveFocus();
  });

  test('1 つコピーしたら、確認なしで閉じられる', async () => {
    const user = userEvent.setup();
    const { dialog, copied } = await addInvites(user);
    const d = within(dialog);
    await user.click(d.getByRole('button', { name: '田中 次郎 の URL をコピー' }));
    await waitFor(() => expect(copied).toEqual([URL_A]));
    await user.click(d.getByRole('button', { name: '閉じる' }));
    expect(dialog).not.toBeInTheDocument();
    noSecrets();
  });

  test('再発行：モーダルで新しい URL を出し、閉じたら、その人の「URL を再発行」にフォーカスが戻る', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route(
        'POST',
        '/api/admin/surveys/voice/invites/inv_a/reissue',
        json({ id: 'inv_a', name: '山田 太郎', url: URL_A }),
      ),
      route('GET', '/api/admin/surveys', json([inviteSurvey()])),
      route('GET', '/api/admin/surveys/voice/invites', json({ invites: INVITEES })),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    await user.click(within(root).getByRole('button', { name: '山田 太郎 の URL を再発行' }));
    const dialog = await within(root).findByRole('dialog', { name: /山田 太郎」の URL を作り直しました/ });
    await user.click(within(dialog).getByRole('button', { name: '山田 太郎 の URL をコピー' }));
    await user.click(await within(dialog).findByRole('button', { name: '閉じる' }));
    await waitFor(() => expect(within(root).getByRole('button', { name: '山田 太郎 の URL を再発行' })).toHaveFocus());
    noSecrets();
  });
});

// @vitest-environment jsdom
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { answersDoc, INVITEES, invitee, inviteSurvey, survey, URL_A, URL_B } from './fixtures';
import { type Call, fakeFetch, json, mount, route } from './support';

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

const listRoute = (...items: Record<string, unknown>[]) => route('GET', '/api/admin/surveys', json(items));
const inviteesRoute = (items: readonly Record<string, unknown>[] = INVITEES) =>
  route('GET', '/api/admin/surveys/voice/invites', json({ invites: items }));
const ISSUED = [
  { id: 'inv_e', name: '田中 次郎', url: URL_A, expiresAt: null },
  { id: 'inv_f', name: '伊藤 恵', url: URL_B, expiresAt: null },
];
const add = (reply = json({ invites: ISSUED }, 201)) => route('POST', '/api/admin/surveys/voice/invites', reply);
const post = (calls: readonly Call[], suffix: string): Call | undefined =>
  calls.find((c) => c.method === 'POST' && c.path.endsWith(suffix));

/** 画面のどこにも（文字・入力欄の値・属性・保存先・アドレス）、URL の秘密が残っていない */
function expectNoSecrets(): void {
  expect(document.body.textContent).not.toContain('SECRET_TOKEN');
  for (const input of document.querySelectorAll('input, textarea')) {
    expect((input as HTMLInputElement).value).not.toContain('SECRET_TOKEN');
  }
  expect(document.body.innerHTML).not.toContain('SECRET_TOKEN');
  expect(window.location.href).not.toContain('SECRET_TOKEN');
  expect(JSON.stringify({ ...localStorage })).not.toContain('SECRET_TOKEN');
}

describe('招待のタブ（一覧・状態）', () => {
  test('招待のアンケートだけ、タブ「招待」が出る（集計／招待／回答一覧／設定）。URL のコピーは出さない', async () => {
    const { fetch } = fakeFetch(listRoute(inviteSurvey()), inviteesRoute());
    const { root } = await mount(fetch, '#/s/voice/invites');
    const tabs = within(within(root).getByRole('navigation', { name: 'このアンケートの画面' }));
    expect(tabs.getAllByRole('link').map((a) => a.textContent)).toEqual(['集計', '招待', '回答一覧', '設定']);
    expect(tabs.getByRole('link', { name: '招待' })).toHaveAttribute('aria-current', 'page');
    expect(within(root).queryByRole('button', { name: '回答用の URL をコピー' })).toBeNull();
  });

  test('パスワードのアンケートには、招待のタブがない。招待の画面は、「招待を使っていません」', async () => {
    const { fetch } = fakeFetch(
      listRoute(survey({ id: 'voice' })),
      route(
        'GET',
        '/api/admin/surveys/voice/invites',
        json({ ok: false, kind: 'not-invite-survey', error: 'x', message: 'x' }, 409),
      ),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    expect(within(root).queryByRole('link', { name: '招待' })).toBeNull();
    expect(within(root).getByText('このアンケートは、招待を使っていません')).toBeInTheDocument();
  });

  test('統計のタイルと、名前・状態のチップ・最終アクセス・提出・期限を出す', async () => {
    const { fetch } = fakeFetch(listRoute(inviteSurvey()), inviteesRoute());
    const { root } = await mount(fetch, '#/s/voice/invites');
    const tile = (name: string) => within(root).getByText(name, { selector: 'dt' }).nextElementSibling;
    expect(tile('招待')).toHaveTextContent('4人');
    expect(tile('未開封')).toHaveTextContent('1人');
    expect(tile('回答中')).toHaveTextContent('1人');
    expect(tile('提出済み')).toHaveTextContent('1人');
    const rows = [...root.querySelectorAll<HTMLElement>('[data-invite]')];
    expect(rows.map((r) => r.dataset.invite)).toEqual(['inv_a', 'inv_b', 'inv_c', 'inv_d']);
    const chips = rows.map((r) => ['未開封', '開封済み', '回答中', '提出済み'].find((t) => within(r).queryByText(t)));
    expect(chips).toEqual(['未開封', '開封済み', '回答中', '提出済み']);
    expect(within(rows[0] as HTMLElement).getByText('山田 太郎')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('まだ')).toBeInTheDocument();
    expect(within(rows[3] as HTMLElement).getByText(/2027-01-3/)).toBeInTheDocument();
    expect(within(rows[3] as HTMLElement).getByText(/7 回/)).toBeInTheDocument();
  });

  test('一覧のカードに「招待」の印。パスワードの文字と、URL のコピーは、出さない', async () => {
    const { fetch } = fakeFetch(listRoute(inviteSurvey(), survey()));
    const { root } = await mount(fetch);
    const card = within(root.querySelector('[data-survey="voice"]') as HTMLElement);
    expect(card.getByText('招待')).toBeInTheDocument();
    expect(card.queryByText(/パスワード/)).toBeNull();
    expect(card.queryByRole('button', { name: 'URL をコピー' })).toBeNull();
    expect(card.getByText('1 / 4 人')).toBeInTheDocument();
    const other = within(root.querySelector('[data-survey="cafe"]') as HTMLElement);
    expect(other.getByText('パスワードあり')).toBeInTheDocument();
  });

  test('招待者がいないときは、次の一手を出す', async () => {
    const { fetch } = fakeFetch(
      listRoute(
        inviteSurvey({
          invites: { total: 0, unopened: 0, opened: 0, answering: 0, submitted: 0, revoked: 0, expired: 0 },
        }),
      ),
      inviteesRoute([]),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    expect(within(root).getByText('まだ、招待者がいません')).toBeInTheDocument();
  });
});

describe('招待者を追加（URL は、1 回だけ）', () => {
  async function pasteNames(root: HTMLElement, user: ReturnType<typeof userEvent.setup>, text: string) {
    if (root.querySelector('dialog') === null) {
      await user.click(within(root).getByRole('button', { name: '招待者を追加' }));
    }
    await user.click(within(root).getByRole('textbox', { name: /招待する人の名前/ }));
    await user.paste(text);
  }

  test('件数を、その場で出す。追加すると、URL の一覧が出る（1 つずつ・すべて・保存）', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(add(), listRoute(inviteSurvey()), inviteesRoute());
    const { root, copied, saved } = await mount(fetch, '#/s/voice/invites');
    expect(root.querySelector('dialog')).toBeNull(); // 常設のフォームは、ない
    await user.click(within(root).getByRole('button', { name: '招待者を追加' }));
    const form = within(await within(root).findByRole('dialog', { name: '招待者を追加' }));
    expect(form.getByRole('textbox', { name: /招待する人の名前/ })).toHaveFocus();
    expect(form.getByRole('button', { name: '招待者を追加' })).toBeDisabled();
    await pasteNames(root, user, '田中 次郎\n\n  伊藤 恵  \n');
    expect(form.getByText('2 人を追加します')).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: '招待者を追加（2 人）' }));
    const panel = within(await within(root).findByRole('dialog', { name: /2 人の招待 URL/ }));
    expect(post(calls, '/invites')?.body).toEqual({ names: ['田中 次郎', '伊藤 恵'] });
    expect(post(calls, '/invites')?.headers['X-Requested-With']).toBe('oshiete');
    expect(panel.getByLabelText('田中 次郎 の URL')).toHaveValue(URL_A);
    expect(panel.getByRole('note')).toHaveTextContent('二度と表示されません');
    await user.click(panel.getByRole('button', { name: '田中 次郎 の URL をコピー' }));
    await waitFor(() => expect(copied).toEqual([URL_A]));
    await user.click(panel.getByRole('button', { name: 'すべてコピー（名前と URL）' }));
    await waitFor(() => expect(copied[1]).toBe(`田中 次郎\t${URL_A}\n伊藤 恵\t${URL_B}\n`));
    await user.click(panel.getByRole('button', { name: 'ファイルとして保存' }));
    expect(saved).toEqual([{ filename: 'voice-invites.tsv', text: `田中 次郎\t${URL_A}\n伊藤 恵\t${URL_B}\n` }]);
    // 同じダイアログの中身が差し替わる：名前の欄は、もうない
    expect(within(root).queryByRole('textbox', { name: /招待する人の名前/ })).toBeNull();
    expect(root.querySelectorAll('dialog')).toHaveLength(1);
  });

  test('期限（任意）は、ISO にして送る', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(add(), listRoute(inviteSurvey()), inviteesRoute());
    const { root } = await mount(fetch, '#/s/voice/invites');
    await pasteNames(root, user, '田中 次郎');
    await user.type(within(root).getByLabelText(/この招待の期限/), '2027-01-31T18:00');
    await user.click(within(root).getByRole('button', { name: '招待者を追加（1 人）' }));
    await within(root).findByRole('dialog', { name: /招待 URL/ });
    expect(post(calls, '/invites')?.body).toEqual({
      names: ['田中 次郎'],
      expiresAt: new Date('2027-01-31T18:00').toISOString(),
    });
  });

  test('閉じる前に確認する。閉じたら、URL は、画面のどこにも残らない（戻る／閉じる）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(add(), listRoute(inviteSurvey()), inviteesRoute());
    const { root } = await mount(fetch, '#/s/voice/invites');
    await pasteNames(root, user, '田中 次郎\n伊藤 恵');
    await user.click(within(root).getByRole('button', { name: '招待者を追加（2 人）' }));
    const panel = within(await within(root).findByRole('dialog', { name: /招待 URL/ }));
    expect(document.body.textContent).not.toContain('SECRET_TOKEN'); // 文字としては出さず、入力欄の値だけ
    await user.click(panel.getByRole('button', { name: '閉じる' }));
    expect(panel.getByRole('group', { name: '閉じる前の確認' })).toHaveTextContent('二度と表示されません');
    await user.click(panel.getByRole('button', { name: '戻る' }));
    expect(panel.getByLabelText('田中 次郎 の URL')).toHaveValue(URL_A);
    await user.click(panel.getByRole('button', { name: '閉じる' }));
    await user.click(panel.getByRole('button', { name: '閉じる（二度と表示されません）' }));
    expect(within(root).queryByRole('dialog', { name: /招待 URL/ })).toBeNull();
    expectNoSecrets();
  });

  test('別の画面へ移っても、戻っても、URL は出ない。一覧の応答にも、URL はない', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(add(), listRoute(inviteSurvey()), inviteesRoute());
    const { root, app } = await mount(fetch, '#/s/voice/invites');
    await pasteNames(root, user, '田中 次郎');
    await user.click(within(root).getByRole('button', { name: '招待者を追加（1 人）' }));
    await within(root).findByRole('dialog', { name: /招待 URL/ });
    window.location.hash = '#/';
    await new Promise((r) => setTimeout(r, 0));
    await app.ready();
    window.location.hash = '#/s/voice/invites';
    await new Promise((r) => setTimeout(r, 0));
    await app.ready();
    expect(within(root).queryByRole('dialog', { name: /招待 URL/ })).toBeNull();
    expectNoSecrets();
  });

  test('貼った中の重複・招待済み・長すぎる名前は、送る前に、その場で出す（送らない）', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(listRoute(inviteSurvey()), inviteesRoute());
    const { root } = await mount(fetch, '#/s/voice/invites');
    await pasteNames(root, user, '田中 次郎\n田中 次郎');
    const send = within(root.querySelector('dialog') as HTMLElement).getByRole('button', { name: /招待者を追加/ });
    expect(within(root).getByText(/貼った中で、重なっています：田中 次郎/)).toBeInTheDocument();
    expect(send).toBeDisabled();
    await user.clear(within(root).getByRole('textbox', { name: /招待する人の名前/ }));
    await pasteNames(root, user, '山田 太郎');
    expect(within(root).getByText(/すでに招待済みです：山田 太郎/)).toBeInTheDocument();
    await user.clear(within(root).getByRole('textbox', { name: /招待する人の名前/ }));
    await pasteNames(root, user, 'あ'.repeat(61));
    expect(within(root).getByText(/60 文字までです/)).toBeInTheDocument();
    expect(send).toBeDisabled();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  test('サーバーの 409（名前の重複）：理由と、該当の名前を出す。URL の一覧は出ない', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      add(
        json(
          {
            ok: false,
            kind: 'duplicate-name',
            error: '名前が重なっています',
            message: '名前が重なっています',
            errors: ['名前が重なっています'],
            names: ['田中 次郎'],
          },
          409,
        ),
      ),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    await pasteNames(root, user, '田中 次郎\n伊藤 恵');
    await user.click(within(root).getByRole('button', { name: '招待者を追加（2 人）' }));
    const alert = await within(root).findByRole('alert');
    expect(alert).toHaveTextContent('名前が重なっています');
    expect(within(alert).getByText('田中 次郎')).toBeInTheDocument();
    expect(within(root).queryByRole('dialog', { name: /招待 URL/ })).toBeNull();
    expect(within(root).getByRole('textbox', { name: /招待する人の名前/ })).toHaveValue('田中 次郎\n伊藤 恵');
  });

  test('エラーの理由は、`message` を優先して出す（コードの文字ではなく）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      add(
        json({ ok: false, kind: 'invalid-name', error: 'invalid-name', message: '名前に使えない文字があります' }, 400),
      ),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    await pasteNames(root, user, '田中 次郎');
    await user.click(within(root).getByRole('button', { name: '招待者を追加（1 人）' }));
    const alert = await within(root).findByRole('alert');
    expect(alert).toHaveTextContent('名前に使えない文字があります');
    expect(alert).not.toHaveTextContent('invalid-name');
  });
});

describe('行の操作', () => {
  const rowOf = (root: HTMLElement, id: string) => within(root.querySelector(`[data-invite="${id}"]`) as HTMLElement);
  const openMenu = async (root: HTMLElement, user: ReturnType<typeof userEvent.setup>, id: string, item: RegExp) => {
    await user.click(rowOf(root, id).getByRole('button', { name: /そのほかの操作/ }));
    await user.click(rowOf(root, id).getByRole('menuitem', { name: item }));
  };

  test('URL を再発行：確認なしで POST し、新しい URL を 1 回だけ出す（古い URL は無効と伝える）', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route(
        'POST',
        '/api/admin/surveys/voice/invites/inv_a/reissue',
        json({ id: 'inv_a', name: '山田 太郎', url: URL_A }),
      ),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    await user.click(rowOf(root, 'inv_a').getByRole('button', { name: '山田 太郎 の URL を再発行' }));
    const panel = within(await within(root).findByRole('dialog', { name: /山田 太郎」の URL を作り直しました/ }));
    expect(panel.getByLabelText('山田 太郎 の URL')).toHaveValue(URL_A);
    expect(panel.getByRole('note')).toHaveTextContent('二度と表示されません');
    expect(post(calls, '/reissue')?.headers['X-Requested-With']).toBe('oshiete');
    await user.click(panel.getByRole('button', { name: '閉じる' }));
    await user.click(panel.getByRole('button', { name: '閉じる（二度と表示されません）' }));
    expectNoSecrets();
  });

  test('取り消し：確認してから POST する。やめれば、何も送らない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/voice/invites/inv_b/revoke', json({ ok: true })),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    await openMenu(root, user, 'inv_b', /取り消し/);
    const form = within(await within(root).findByRole('dialog', { name: /URL を取り消す/ }));
    expect(form.getByText(/回答は、残ります/)).toBeInTheDocument();
    expect(form.getByRole('button', { name: 'やめる' })).toHaveFocus();
    await user.click(form.getByRole('button', { name: 'やめる' }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    await openMenu(root, user, 'inv_b', /取り消し/);
    await user.click(
      within(await within(root).findByRole('dialog', { name: /URL を取り消す/ })).getByRole('button', {
        name: '取り消す',
      }),
    );
    await waitFor(() => expect(post(calls, '/inv_b/revoke')).toBeDefined());
    expect(await within(root).findByText('「佐藤 花子」の URL を取り消しました。')).toBeInTheDocument();
  });

  test('削除：回答も消えると警告して、確認してから DELETE する', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('DELETE', '/api/admin/surveys/voice/invites/inv_c', json({ ok: true })),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    await openMenu(root, user, 'inv_c', /削除/);
    const form = within(await within(root).findByRole('dialog', { name: /を削除する/ }));
    expect(form.getByText(/回答も、消えます/)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
    await user.click(form.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(calls.find((c) => c.method === 'DELETE')?.headers['X-Requested-With']).toBe('oshiete');
    expect(await within(root).findByText('「鈴木 一郎」を削除しました。')).toBeInTheDocument();
  });

  test('期限を変える（アンケートの期限に従う＝null）・名前を直す（PATCH）。名前の重複は、理由を出す', async () => {
    const user = userEvent.setup();
    let patchReply = json({ ok: true });
    const { fetch, calls } = fakeFetch(
      (call) => (call.method === 'PATCH' ? patchReply : undefined),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    await openMenu(root, user, 'inv_d', /期限を変える/);
    const expire = within(await within(root).findByRole('dialog', { name: '期限を変える' }));
    await user.click(expire.getByRole('checkbox', { name: 'アンケートの期限に従う' }));
    await user.click(expire.getByRole('button', { name: '期限を変える' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.path).toBe('/api/admin/surveys/voice/invites/inv_d');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expiresAt: null });

    patchReply = json(
      {
        ok: false,
        kind: 'duplicate-name',
        error: '同じ名前の人がいます',
        message: '同じ名前の人がいます',
        names: ['佐藤 花子'],
      },
      409,
    );
    await openMenu(root, user, 'inv_a', /名前を直す/);
    const rename = within(await within(root).findByRole('dialog', { name: '名前を直す' }));
    expect(rename.getByRole('textbox', { name: '新しい名前' })).toHaveFocus();
    await user.clear(rename.getByRole('textbox', { name: '新しい名前' }));
    await user.type(rename.getByRole('textbox', { name: '新しい名前' }), '  佐藤 花子 ');
    await user.click(rename.getByRole('button', { name: '名前を直す' }));
    expect(await rename.findByRole('alert')).toHaveTextContent('同じ名前の人がいます');
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ name: '佐藤 花子' });
  });
});

describe('招待のフォームのモーダル（やめる・失敗・二重送信）', () => {
  const openRename = async (root: HTMLElement, user: ReturnType<typeof userEvent.setup>) => {
    await user.click(
      within(root.querySelector('[data-invite="inv_a"]') as HTMLElement).getByRole('button', {
        name: /そのほかの操作/,
      }),
    );
    await user.click(
      within(root.querySelector('[data-invite="inv_a"]') as HTMLElement).getByRole('menuitem', { name: /名前を直す/ }),
    );
    return within(await within(root).findByRole('dialog', { name: '名前を直す' }));
  };

  test('名前を直す：変えていなければ、やめるはすぐ閉じる。書き換えたら、確認する（戻るで残る・やめるで消える）。フォーカスは「…」へ', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(listRoute(inviteSurvey()), inviteesRoute());
    const { root } = await mount(fetch, '#/s/voice/invites');
    let form = await openRename(root, user);
    await user.click(form.getByRole('button', { name: 'やめる' }));
    expect(root.querySelector('dialog')).toBeNull();
    form = await openRename(root, user);
    await user.type(form.getByRole('textbox', { name: '新しい名前' }), 'さん');
    root.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('dialog')).not.toBeNull();
    expect(form.getByRole('group', { name: '閉じる前の確認' })).toHaveTextContent('入力した内容は、消えます');
    await user.click(form.getByRole('button', { name: '戻る' }));
    expect(form.getByRole('textbox', { name: '新しい名前' })).toHaveValue('山田 太郎さん');
    await user.click(root.querySelector('dialog') as HTMLElement); // 背景
    await user.click(form.getByRole('button', { name: 'やめる（入力が消えます）' }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(
      within(root.querySelector('[data-invite="inv_a"]') as HTMLElement).getByRole('button', {
        name: /そのほかの操作/,
      }),
    ).toHaveFocus();
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
  });

  test('名前が空・変わっていないときは、送らず、モーダルの中に理由を出す。二重に押しても、1 回しか送らない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('PATCH', '/api/admin/surveys/voice/invites/inv_a', json({ ok: true })),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    const form = await openRename(root, user);
    await user.click(form.getByRole('button', { name: '名前を直す' }));
    expect(form.getByRole('alert')).toHaveTextContent('変わっていません');
    await user.clear(form.getByRole('textbox', { name: '新しい名前' }));
    await user.click(form.getByRole('button', { name: '名前を直す' }));
    expect(form.getByRole('alert')).toHaveTextContent('名前が空です');
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    await user.type(form.getByRole('textbox', { name: '新しい名前' }), '山田 次郎');
    await user.dblClick(form.getByRole('button', { name: '名前を直す' }));
    await waitFor(() => expect(root.querySelector('dialog')).toBeNull());
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });

  test('取り消し・削除の失敗は、モーダルの中に出す（閉じない）', async () => {
    const user = userEvent.setup();
    const { fetch } = fakeFetch(
      route(
        'POST',
        '/api/admin/surveys/voice/invites/inv_b/revoke',
        json({ ok: false, kind: 'invite-not-found', error: 'x', message: '招待者が見つかりません' }, 404),
      ),
      listRoute(inviteSurvey()),
      inviteesRoute(),
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    const row = within(root.querySelector('[data-invite="inv_b"]') as HTMLElement);
    await user.click(row.getByRole('button', { name: /そのほかの操作/ }));
    await user.click(row.getByRole('menuitem', { name: /取り消し/ }));
    const dialog = within(await within(root).findByRole('dialog', { name: /URL を取り消す/ }));
    await user.click(dialog.getByRole('button', { name: '取り消す' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('招待者が見つかりません');
    expect(root.querySelector('dialog')).not.toBeNull();
  });
});

describe('パスワードの節・公開の手順・名前の表示', () => {
  test('設定：招待では、パスワードの節（変更の欄・URL）を出さず、1 文で伝える', async () => {
    const { fetch } = fakeFetch(listRoute(inviteSurvey(), survey()));
    const { root } = await mount(fetch, '#/s/voice/settings');
    expect(within(root).getByText('招待では、パスワードは使いません。')).toBeInTheDocument();
    expect(within(root).queryByRole('form', { name: /のパスワード/ })).toBeNull();
    expect(within(root).queryByText('回答用の URL')).toBeNull();
    expect(within(root).getByRole('link', { name: /招待者を管理する/ })).toHaveAttribute('href', '#/s/voice/invites');
  });

  test('公開：「招待」を選ぶと、パスワードの手順が 1 文に変わり、access:invite（share は distribute）で送って、招待のタブへ移る', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route(
        'PUT',
        '/api/admin/surveys/voice',
        json({ ok: true, url: 'https://x.example/s/voice', hash: 'h', created: true }),
      ),
      listRoute(inviteSurvey()),
      inviteesRoute([]),
    );
    const { root } = await mount(fetch, '#/publish');
    expect(within(root).getByRole('radio', { name: /配布/ })).toBeChecked();
    expect(within(root).getByRole('radio', { name: /自動で作る/ })).toBeInTheDocument();
    await user.upload(
      within(root).getByLabelText(/アンケートの JSON/),
      new File([JSON.stringify({ id: 'voice', title: '顧客の声' })], 's.json'),
    );
    await within(root).findByText('読み込みました：', { exact: false });
    await user.click(within(root).getByRole('radio', { name: /招待/ }));
    expect(within(root).queryByRole('radio', { name: /自動で作る/ })).toBeNull();
    expect(
      within(root).getByText('招待では、パスワードは使いません。公開したあと、招待者を追加します。'),
    ).toBeInTheDocument();
    await user.click(within(root).getByRole('button', { name: '公開する' }));
    await waitFor(() => expect(window.location.hash).toBe('#/s/voice/invites'));
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.body).toEqual({ survey: { id: 'voice', title: '顧客の声' }, share: 'distribute', access: 'invite' });
  });

  test('公開：配布に戻すと、パスワードの手順が戻り、access は送らない', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route(
        'PUT',
        '/api/admin/surveys/cafe',
        json({ ok: true, url: 'https://x.example/s/cafe', hash: 'h', created: true, password: 'pw-1' }),
      ),
      listRoute(survey()),
    );
    const { root } = await mount(fetch, '#/publish');
    await user.upload(
      within(root).getByLabelText(/アンケートの JSON/),
      new File([JSON.stringify({ id: 'cafe', title: 'カフェ' })], 's.json'),
    );
    await within(root).findByText('読み込みました：', { exact: false });
    await user.click(within(root).getByRole('radio', { name: /招待/ }));
    await user.click(within(root).getByRole('radio', { name: /配布/ }));
    expect(within(root).getByRole('radio', { name: /自動で作る/ })).toBeInTheDocument();
    await user.click(within(root).getByRole('button', { name: '公開する' }));
    await within(root).findByLabelText('パスワード（この 1 回だけ表示）');
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      survey: { id: 'cafe', title: 'カフェ' },
      share: 'distribute',
    });
  });

  test('回答一覧：招待のときは、名前を出す（匿名の ID ではなく）', async () => {
    const row = {
      rid: 'inv_a',
      name: '山田 太郎',
      status: 'submitted',
      updatedAt: '2026-12-03T10:00:00.000Z',
      submittedAt: '2026-12-03T10:00:00.000Z',
      doc: answersDoc([{ id: 'q1', type: 'single', question: 'Q', status: 'answered', text: 'A' }]),
    };
    const { fetch } = fakeFetch(
      listRoute(inviteSurvey()),
      route('GET', '/api/admin/surveys/voice/responses', json({ responses: [row] })),
    );
    const { root } = await mount(fetch, '#/s/voice/responses');
    expect(within(root).getByText('山田 太郎')).toBeInTheDocument();
    expect(root.querySelector('.response-id code')).toBeNull();
    window.location.hash = '#/s/voice/responses/inv_a';
    await waitFor(() =>
      expect(within(root).getByRole('heading', { name: '山田 太郎 さんの回答' })).toBeInTheDocument(),
    );
  });

  test('集計：招待のときは、名前をそのまま出す（「回答者」の接頭を付けない）', async () => {
    const aggregate = {
      respondents: { total: 1, submitted: 1, partial: 0 },
      questions: [
        {
          id: 'q',
          type: 'text',
          question: '意見',
          n: 1,
          statuses: {},
          texts: [{ respondent: '山田 太郎', kind: 'answer', text: 'よい' }],
        },
      ],
    };
    const { fetch } = fakeFetch(
      listRoute(inviteSurvey(), survey()),
      route('GET', '/api/admin/surveys/voice/aggregate', json(aggregate)),
    );
    const { root } = await mount(fetch, '#/s/voice/aggregate');
    expect(root.querySelector('.quote-by')).toHaveTextContent('山田 太郎');
    expect(root.querySelector('.quote-by')).not.toHaveTextContent('回答者');
  });
});

describe('招待者の応答の parse', () => {
  test('形の違う応答は、全体を断る（状態が未知・名前がない）', async () => {
    const { fetch } = fakeFetch(listRoute(inviteSurvey()), inviteesRoute([invitee({ status: 'weird' })]));
    const { root } = await mount(fetch, '#/s/voice/invites');
    expect(within(root).getByRole('alert')).toHaveTextContent('形が、想定と違います');
  });
});

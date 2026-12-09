// @vitest-environment jsdom
// 管理画面の「能力の表」：モード（配布＋パスワード・パスワードなし・共同回答・招待）× 状態（公開中・参照のみ・閲覧禁止・期限切れ）で、
// 入口（タブ・ボタン・節）が、仕様どおりに、出る／出ない。ある組み合わせで入口が消える・出ているのに効かない、を固定する。
// そのあと、状態を変えた（追加・取り消し・パスワード・削除）あとの、画面の更新とフォーカス。
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { INVITEES, invitee, inviteSurvey, responses, survey } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const STATES = {
  公開中: {},
  参照のみ: { status: 'closed', effectiveStatus: 'closed' },
  閲覧禁止: { status: 'hidden', effectiveStatus: 'hidden' },
  期限切れ: { expired: true, effectiveStatus: 'closed', deadline: '2026-12-01T00:00:00.000Z' },
} as const;

interface Mode {
  readonly summary: (state: Record<string, unknown>) => Record<string, unknown>;
  readonly rid: string;
  /** 仕様（docs/design.md）：その入口が、出るか */
  readonly tabInvites: boolean;
  readonly headerUrlCopy: boolean;
  readonly passwordForm: boolean;
  readonly urlCard: boolean;
  readonly importButton: boolean;
  readonly responseDelete: boolean;
}

const MODES: Readonly<Record<string, Mode>> = {
  '配布（パスワードあり）': {
    summary: (s) => survey({ id: 'm', ...s }),
    rid: 'ab12cd34',
    tabInvites: false,
    headerUrlCopy: true,
    passwordForm: true,
    urlCard: true,
    importButton: true,
    responseDelete: true,
  },
  '配布（パスワードなし）': {
    summary: (s) => survey({ id: 'm', hasPassword: false, ...s }),
    rid: 'ab12cd34',
    tabInvites: false,
    headerUrlCopy: true,
    passwordForm: true,
    urlCard: true,
    importButton: true,
    responseDelete: true,
  },
  // 共同回答：管理者の取り込みはしない（回答者の画面から読み込む）・部屋は管理画面から消せない（`DELETE …/responses/room` は 404）
  共同回答: {
    summary: (s) => survey({ id: 'm', share: 'collaborate', ...s }),
    rid: 'room',
    tabInvites: false,
    headerUrlCopy: true,
    passwordForm: true,
    urlCard: true,
    importButton: false,
    responseDelete: false,
  },
  // 招待：パスワードも、アンケートの URL もない（招待者ごとの URL）・取り込みはしない
  招待: {
    summary: (s) => inviteSurvey({ id: 'm', ...s }),
    rid: 'inv_0123456789abcdef0123456789abcdef',
    tabInvites: true,
    headerUrlCopy: false,
    passwordForm: false,
    urlCard: false,
    importButton: false,
    responseDelete: true,
  },
};

const cases = Object.entries(MODES).flatMap(([mode, spec]) =>
  Object.entries(STATES).map(([state, overrides]) => ({ mode, state, spec, overrides })),
);

const mountAs = (spec: Mode, overrides: Record<string, unknown>, hash: string) => {
  const row = { ...responses.responses[0], rid: spec.rid };
  return mount(
    fakeFetch(
      route('GET', '/api/admin/surveys', json([spec.summary(overrides)])),
      route('GET', '/api/admin/surveys/m/responses', json({ ...responses, responses: [row] })),
      route('GET', '/api/admin/surveys/m/invites', json({ invites: INVITEES })),
    ).fetch,
    hash,
  );
};

describe.each(cases)('能力の表：$mode × $state', ({ spec, overrides }) => {
  test('頭：タブ（招待は招待だけ）・CSV・URL のコピー', async () => {
    const { root } = await mountAs(spec, overrides, '#/s/m/aggregate');
    const tabs = within(within(root).getByRole('navigation', { name: 'このアンケートの画面' }));
    expect(tabs.queryByRole('link', { name: '招待' }) !== null).toBe(spec.tabInvites);
    for (const name of ['集計', '回答一覧', '設定']) expect(tabs.getByRole('link', { name })).toBeInTheDocument();
    expect(within(root).getByRole('link', { name: /CSV をダウンロード/ })).toBeInTheDocument();
    expect(within(root).queryByRole('button', { name: '回答用の URL をコピー' }) !== null).toBe(spec.headerUrlCopy);
  });

  test('設定：パスワードの節・回答用の URL は、招待にない。書き出し・削除は、どれにもある', async () => {
    const { root } = await mountAs(spec, overrides, '#/s/m/settings');
    expect(within(root).queryByRole('form', { name: /のパスワード/ }) !== null).toBe(spec.passwordForm);
    expect(within(root).queryByRole('button', { name: 'URL をコピー' }) !== null).toBe(spec.urlCard);
    expect(within(root).getByRole('link', { name: '定義（JSON）をダウンロード' })).toBeInTheDocument();
    expect(within(root).getByRole('link', { name: 'HTML（オフライン用）をダウンロード' })).toBeInTheDocument();
    expect(within(root).getByRole('button', { name: /このアンケートを削除/ })).toBeInTheDocument();
    expect(within(root).getByRole('form', { name: /の公開の状態/ })).toBeInTheDocument();
  });

  test('回答一覧：取り込み（配布＋パスワードだけ）・回答の削除（共同回答は、できないので出さない）', async () => {
    const { root } = await mountAs(spec, overrides, '#/s/m/responses');
    expect(within(root).queryByRole('button', { name: '回答ファイルを取り込む' }) !== null).toBe(spec.importButton);
    // 出さないときは、理由を、文で言う
    if (!spec.importButton) expect(root.querySelector('.import-note')).not.toBeNull();
    expect(within(root).queryByRole('button', { name: '削除' }) !== null).toBe(spec.responseDelete);
  });

  test('回答の詳細：削除のボタン（共同回答は、出さない）', async () => {
    const { root } = await mountAs(spec, overrides, `#/s/m/responses/${spec.rid}`);
    expect(within(root).queryByRole('button', { name: 'この回答を削除' }) !== null).toBe(spec.responseDelete);
    if (!spec.responseDelete) expect(root).toHaveTextContent('共同回答は、管理画面から削除できません');
  });
});

describe('招待に、パスワードの文言を残さない', () => {
  test('設定の公開の状態：選びの説明に「パスワード」を出さず、専用の URL と言う', async () => {
    const user = userEvent.setup();
    const { root } = await mountAs(MODES.招待 as Mode, {}, '#/s/m/settings');
    const form = within(within(root).getByRole('form', { name: /の公開の状態/ }));
    for (const name of [/公開中/, /公開停止/, /閲覧禁止/]) {
      await user.click(form.getByRole('radio', { name }));
      expect(root.querySelector('.seg-note')?.textContent ?? '').not.toContain('パスワード');
    }
    await user.click(form.getByRole('radio', { name: /公開中/ }));
    expect(root.querySelector('.seg-note')).toHaveTextContent('専用の URL');
  });
});

describe('公開の状態：期限切れ・一言', () => {
  const expired = survey({
    id: 'cafe',
    expired: true,
    effectiveStatus: 'closed',
    deadline: '2026-12-01T00:00:00.000Z',
  });
  const statusForm = (root: HTMLElement) => within(within(root).getByRole('form', { name: /の公開の状態/ }));

  test('期限が過ぎたまま「公開中」にはできない（効かないのに、成功の知らせを出さない）：何も送らず、理由を出す', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(route('GET', '/api/admin/surveys', json([expired])));
    const { root } = await mount(fetch, '#/s/cafe/settings');
    await user.click(statusForm(root).getByRole('button', { name: '変更する' }));
    expect(await within(root).findByRole('alert')).toHaveTextContent('締め切りが過ぎています');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(within(root).queryByText(/にしました/)).toBeNull();
  });

  test('期限を、先の日時にするか「期限なし」にすれば、公開中に戻せる', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/open', json({ ok: true })),
      route('GET', '/api/admin/surveys', json([expired])),
    );
    const { root } = await mount(fetch, '#/s/cafe/settings');
    await user.click(statusForm(root).getByRole('checkbox', { name: '期限なし' }));
    await user.click(statusForm(root).getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/open'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/open'))?.body).toEqual({ deadline: null });
  });

  test('参照のみのアンケートの設定：いまの一言が、欄に入っている（そのまま変更しても、消えない）', async () => {
    const user = userEvent.setup();
    const { fetch, calls } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/close', json({ ok: true })),
      route(
        'GET',
        '/api/admin/surveys',
        json([survey({ status: 'closed', effectiveStatus: 'closed', closeMessage: 'また来月' })]),
      ),
    );
    const { root } = await mount(fetch, '#/s/cafe/settings');
    expect(statusForm(root).getByRole('textbox', { name: /一言/ })).toHaveValue('また来月');
    await user.click(statusForm(root).getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/close'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/close'))?.body).toEqual({ message: 'また来月' });
  });
});

describe('状態を変えたあと、画面が古いままにならない', () => {
  test('招待者を追加・削除すると、頭の統計（招待の人数）も、変わる', async () => {
    const user = userEvent.setup();
    let list = [invitee({ id: 'inv_a' }), invitee({ id: 'inv_b', name: '佐藤 花子' })];
    const counts = () => ({
      total: list.length,
      unopened: list.length,
      opened: 0,
      answering: 0,
      submitted: 0,
      revoked: 0,
      expired: 0,
    });
    const { fetch } = fakeFetch(
      route('POST', '/api/admin/surveys/voice/invites', () => {
        list = [...list, invitee({ id: 'inv_c', name: '田中 次郎' })];
        return json(
          { invites: [{ id: 'inv_c', name: '田中 次郎', url: 'https://x.example/s/voice/i/T', expiresAt: null }] },
          201,
        );
      }),
      route('DELETE', '/api/admin/surveys/voice/invites/inv_c', () => {
        list = list.filter((i) => i.id !== 'inv_c');
        return json({ ok: true });
      }),
      (call) =>
        call.method === 'GET' && call.path === '/api/admin/surveys'
          ? json([inviteSurvey({ invites: counts() })])
          : undefined,
      (call) =>
        call.method === 'GET' && call.path === '/api/admin/surveys/voice/invites' ? json({ invites: list }) : undefined,
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    const tiles = () => root.querySelector('.survey-head')?.textContent ?? '';
    expect(tiles()).toContain('招待2人');
    await user.click(within(root).getByRole('button', { name: '招待者を追加' }));
    const dialog = within(await within(root).findByRole('dialog'));
    await user.type(dialog.getByRole('textbox', { name: /名前/ }), '田中 次郎');
    await user.click(dialog.getByRole('button', { name: /招待者を追加（1 人）/ }));
    await user.click(await dialog.findByRole('button', { name: '閉じる' }));
    await user.click(dialog.getByRole('button', { name: '閉じる（二度と表示されません）' }));
    await waitFor(() => expect(tiles()).toContain('招待3人'));
    expect(root.querySelectorAll('.invite-row')).toHaveLength(3);

    const row = within(root.querySelector('[data-invite="inv_c"]') as HTMLElement);
    await user.click(row.getByRole('button', { name: /そのほかの操作/ }));
    await user.click(row.getByRole('menuitem', { name: /削除/ }));
    await user.click(within(await within(root).findByRole('dialog')).getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(tiles()).toContain('招待2人'));
    expect(root.querySelectorAll('.invite-row')).toHaveLength(2);
    // 行が消えたあと、フォーカスは、一覧の外の次の操作（招待者を追加）へ
    expect(within(root).getByRole('button', { name: '招待者を追加' })).toHaveFocus();
  });

  test('取り消しのあと、フォーカスは、同じ人の「…」に残る（描き直しで、body に落ちない）。取り消し済みの人に、取り消しは出さない', async () => {
    const user = userEvent.setup();
    let status = 'opened';
    const { fetch } = fakeFetch(
      route('POST', '/api/admin/surveys/voice/invites/inv_b/revoke', () => {
        status = 'revoked';
        return json({ ok: true });
      }),
      route('GET', '/api/admin/surveys', json([inviteSurvey()])),
      (call) =>
        call.method === 'GET' && call.path === '/api/admin/surveys/voice/invites'
          ? json({ invites: INVITEES.map((i) => (i.id === 'inv_b' ? { ...i, status } : i)) })
          : undefined,
    );
    const { root } = await mount(fetch, '#/s/voice/invites');
    const rowOf = () => within(root.querySelector('[data-invite="inv_b"]') as HTMLElement);
    await user.click(rowOf().getByRole('button', { name: /そのほかの操作/ }));
    await user.click(rowOf().getByRole('menuitem', { name: /取り消し/ }));
    await user.click(within(await within(root).findByRole('dialog')).getByRole('button', { name: '取り消す' }));
    await within(root).findByText('「佐藤 花子」の URL を取り消しました。');
    await waitFor(() => expect(rowOf().getByText('取り消し', { selector: '.chip' })).toBeInTheDocument());
    expect(rowOf().getByRole('button', { name: /そのほかの操作/ })).toHaveFocus();
    expect(rowOf().queryByRole('menuitem', { name: /取り消し/ })).toBeNull();
  });

  test('パスワードを変えると、頭の「パスワードあり／なし」と節の説明も、変わる（新しいパスワードの表示は、閉じない）', async () => {
    const user = userEvent.setup();
    let hasPassword = true;
    const { fetch } = fakeFetch(
      route('POST', '/api/admin/surveys/cafe/password', () => {
        hasPassword = false;
        return json({ ok: true });
      }),
      (call) =>
        call.method === 'GET' && call.path === '/api/admin/surveys' ? json([survey({ hasPassword })]) : undefined,
    );
    const { root } = await mount(fetch, '#/s/cafe/settings');
    expect(root.querySelector('.survey-head .meta')).toHaveTextContent('パスワードあり');
    const form = within(within(root).getByRole('form', { name: /のパスワード/ }));
    await user.click(form.getByRole('radio', { name: /パスワードなし/ }));
    await user.click(form.getByRole('button', { name: '変更する' }));
    await waitFor(() => expect(root.querySelector('.survey-head .meta')).toHaveTextContent('パスワードなし'));
    expect(within(root).getByText(/いまは、パスワードがありません/)).toBeInTheDocument();
  });

  test('一覧で削除したあと、フォーカスは、一覧の見出しに戻る（body に落ちない）', async () => {
    const user = userEvent.setup();
    let items = [survey({ id: 'a', title: 'A' }), survey({ id: 'b', title: 'B' })];
    const { fetch } = fakeFetch(
      route('DELETE', '/api/admin/surveys/a?confirm=a', () => {
        items = items.filter((s) => s.id !== 'a');
        return json({ ok: true });
      }),
      (call) => (call.method === 'GET' && call.path === '/api/admin/surveys' ? json(items) : undefined),
    );
    const { root } = await mount(fetch, '#/');
    const card = within(root.querySelector('[data-survey="a"]') as HTMLElement);
    await user.click(card.getByRole('button', { name: /そのほかの操作/ }));
    await user.click(card.getByRole('menuitem', { name: /削除/ }));
    const dialog = within(await within(root).findByRole('dialog'));
    await user.type(dialog.getByRole('textbox'), 'a');
    await user.click(dialog.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(root.querySelector('[data-survey="a"]')).toBeNull());
    expect(within(root).getByRole('heading', { name: 'アンケート', level: 2 })).toHaveFocus();
  });
});

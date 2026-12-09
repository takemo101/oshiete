// @vitest-environment jsdom
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { inviteSurvey, responses, survey } from './fixtures';
import { type Call, fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const PATH = '/api/admin/surveys/cafe/import';
const upload = () => userEvent.setup({ applyAccept: false });
const file = (name: string, text = '{}'): File => new File([text], name);

interface Body {
  readonly files: readonly { name: string; text: string }[];
  readonly dryRun: boolean;
}
const bodyOf = (call: Call): Body => call.body as Body;

const report = (dryRun: boolean, extra: Record<string, unknown> = {}) => ({
  ok: true,
  dryRun,
  imported: 1,
  duplicates: 1,
  skipped: [{ name: 'c.md', reason: '別のアンケートの回答ファイルです' }],
  warnings: [{ name: 'a.md', message: 'アンケートの内容が変わっています' }],
  files: [
    { name: 'a.md', status: 'imported', respondent: '山田', answered: 3 },
    { name: 'b.json', status: 'duplicate' },
    { name: 'c.md', status: 'skipped' },
  ],
  ...extra,
});

const open = async (root: HTMLElement, user: ReturnType<typeof upload>) => {
  await user.click(within(root).getByRole('button', { name: '回答ファイルを取り込む' }));
  return within(await within(root).findByRole('dialog', { name: '回答ファイルを取り込む' }));
};
const pick = async (user: ReturnType<typeof upload>, dialog: ReturnType<typeof within>, files: File[]) => {
  await user.upload(dialog.getByLabelText(/回答ファイルを選ぶ/), files);
};

describe('回答ファイルの取り込み：ボタンの出し分け', () => {
  test('配布＋パスワードだけ、ボタンを出す', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route('GET', '/api/admin/surveys/cafe/responses', json(responses)),
    );
    const { root } = await mount(fetch, '#/s/cafe/responses');
    expect(within(root).getByRole('button', { name: '回答ファイルを取り込む' })).toBeInTheDocument();
  });

  test('招待・共同回答は、ボタンの代わりに理由を出す', async () => {
    for (const [overrides, reason] of [
      [inviteSurvey({ id: 'cafe' }), /招待のアンケートには、回答ファイルを取り込めません/],
      [survey({ share: 'collaborate' }), /共同回答には、管理画面から回答ファイルを取り込めません/],
    ] as const) {
      const { fetch } = fakeFetch(
        route('GET', '/api/admin/surveys', json([overrides])),
        route('GET', '/api/admin/surveys/cafe/responses', json(responses)),
      );
      const { root } = await mount(fetch, '#/s/cafe/responses');
      expect(within(root).queryByRole('button', { name: '回答ファイルを取り込む' })).toBeNull();
      expect(within(root).getByText(reason)).toBeInTheDocument();
    }
  });

  test('取り込んだ回答（rid が imp_）には、「取り込み」の印を出す', async () => {
    const imported = { ...responses.responses[1], rid: 'imp_0123456789abcdef0123456789abcdef' };
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route(
        'GET',
        '/api/admin/surveys/cafe/responses',
        json({ ...responses, responses: [responses.responses[0], imported] }),
      ),
    );
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const rows = [...root.querySelectorAll<HTMLElement>('.response-row')];
    expect(rows[0]).not.toHaveTextContent('取り込み');
    expect(rows[1]).toHaveTextContent('取り込み');
  });
});

describe('回答ファイルの取り込み：プレビューと取り込み', () => {
  const setup = (
    importReply: (call: Call) => ReturnType<typeof json> = (call) => json(report(bodyOf(call).dryRun)),
  ) => {
    let responseFetches = 0;
    const fake = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      (call) => {
        if (call.method === 'GET' && call.path === '/api/admin/surveys/cafe/responses') {
          responseFetches += 1;
          return json(responses);
        }
        return undefined;
      },
      route('POST', PATH, importReply),
    );
    return { ...fake, fetches: () => responseFetches };
  };

  test('複数のファイルを選ぶと、dryRun で送り、ファイルごとの状態・警告・件数・確認の文を出す。まだ書かない', async () => {
    const user = upload();
    const { fetch, calls } = setup();
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    expect(dialog.getByLabelText(/回答ファイルを選ぶ/)).toHaveFocus();
    expect(dialog.getByRole('button', { name: '取り込む' })).toBeDisabled();
    await pick(user, dialog, [file('a.md', 'AAA'), file('b.json', 'BBB'), file('c.md', 'CCC')]);
    const items = await dialog.findAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('取り込む');
    expect(items[0]).toHaveTextContent('a.md');
    expect(items[0]).toHaveTextContent('回答者：山田');
    expect(items[0]).toHaveTextContent('3 問に回答');
    expect(items[0]).toHaveTextContent('アンケートの内容が変わっています');
    expect(items[1]).toHaveTextContent('重複');
    expect(items[2]).toHaveTextContent('取り込めない');
    expect(items[2]).toHaveTextContent('別のアンケートの回答ファイルです');
    expect(dialog.getByText('取り込む 1 件・重複 1 件・取り込めない 1 件')).toBeInTheDocument();
    expect(
      dialog.getByText('回答は、匿名で、足されます。元に戻すには、回答の一覧から 1 件ずつ削除します。'),
    ).toBeVisible();
    expect(dialog.getByRole('button', { name: '取り込む（1 件）' })).toBeEnabled();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(bodyOf(posts[0] as Call)).toEqual({
      dryRun: true,
      files: [
        { name: 'a.md', text: 'AAA' },
        { name: 'b.json', text: 'BBB' },
        { name: 'c.md', text: 'CCC' },
      ],
    });
  });

  test('取り込む：dryRun:false で送り、閉じて、件数をトーストで言い、一覧を読み直す。二重に押しても 1 回', async () => {
    const user = upload();
    const { fetch, calls, fetches } = setup();
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    await pick(user, dialog, [file('a.md'), file('b.json'), file('c.md')]);
    await dialog.findByRole('button', { name: '取り込む（1 件）' });
    const before = fetches();
    await user.dblClick(dialog.getByRole('button', { name: '取り込む（1 件）' }));
    await waitFor(() => expect(root.querySelector('dialog')).toBeNull());
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => bodyOf(c).dryRun)).toEqual([true, false]);
    expect(within(root).getByText('1 件を取り込みました（重複 1 件・取り込めなかった 1 件）')).toBeInTheDocument();
    await waitFor(() => expect(fetches()).toBeGreaterThan(before));
  });

  test('画面で除くもの：読めない・.md/.json でない・1 MB 超・200 超は、送らず、理由つきでプレビューに出す', async () => {
    const user = upload();
    const { fetch, calls } = setup((call) =>
      json({
        ok: true,
        dryRun: bodyOf(call).dryRun,
        imported: bodyOf(call).files.length,
        duplicates: 0,
        skipped: [],
        warnings: [],
        files: bodyOf(call).files.map((f) => ({ name: f.name, status: 'imported' })),
      }),
    );
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    const unreadable = file('bad.md');
    Object.defineProperty(unreadable, 'text', { value: () => Promise.reject(new Error('読めない')) });
    const big = new File([new Uint8Array(1024 * 1024 + 1)], 'big.json');
    const many = Array.from({ length: 200 }, (_, i) => file(`ok-${i}.json`));
    await pick(user, dialog, [unreadable, big, file('memo.txt'), ...many, file('over.md')]);
    await dialog.findByText(/取り込む 200 件/);
    const sent = bodyOf(calls.find((c) => c.method === 'POST') as Call).files.map((f) => f.name);
    expect(sent).toHaveLength(200);
    expect(sent).not.toContain('bad.md');
    expect(sent).not.toContain('over.md');
    const text = dialog.getByRole('list').textContent ?? '';
    expect(text).toContain('ファイルを読めませんでした');
    expect(text).toContain('1 MB を超えています');
    expect(text).toContain('.md か .json のファイルではありません');
    expect(text).toContain('1 回に取り込めるのは、200 ファイルまでです');
    expect(dialog.getByText('取り込む 200 件・重複 0 件・取り込めない 4 件')).toBeInTheDocument();
  });

  test('取り込めるものが 1 つもないときは、取り込めない。読めないファイルは、API に送らない', async () => {
    const user = upload();
    const { fetch, calls } = setup();
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    const unreadable = file('bad.md');
    Object.defineProperty(unreadable, 'text', { value: () => Promise.reject(new Error('x')) });
    await pick(user, dialog, [unreadable]);
    await dialog.findByText('ファイルを読めませんでした');
    expect(dialog.getByRole('button', { name: '取り込む' })).toBeDisabled();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  test('ファイル名・回答者名は、文字のまま（HTML にならない）', async () => {
    const user = upload();
    const evil = '<img src=x onerror=alert(1)>.md';
    const { fetch } = setup((call) =>
      json({
        ok: true,
        dryRun: bodyOf(call).dryRun,
        imported: 1,
        duplicates: 0,
        skipped: [],
        warnings: [{ name: evil, message: '<script>alert(1)</script>' }],
        files: [{ name: evil, status: 'imported', respondent: '<b>太郎</b>', answered: 1 }],
      }),
    );
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    await pick(user, dialog, [file(evil)]);
    await dialog.findByText(evil);
    expect(root.querySelector('dialog img, dialog script, dialog b')).toBeNull();
    expect(dialog.getByRole('list').textContent).toContain('<b>太郎</b>');
    expect(dialog.getByRole('list').textContent).toContain('<script>alert(1)</script>');
  });

  test('取り込みの失敗は、モーダルの中に出す（閉じない・やり直せる）', async () => {
    const user = upload();
    let fail = true;
    const { fetch } = setup((call) =>
      bodyOf(call).dryRun || !fail
        ? json(report(bodyOf(call).dryRun))
        : json(
            { ok: false, kind: 'import-limit', error: 'x', message: '1 回に取り込めるのは、200 ファイルまでです' },
            400,
          ),
    );
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    await pick(user, dialog, [file('a.md')]);
    await user.click(await dialog.findByRole('button', { name: '取り込む（1 件）' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('1 回に取り込めるのは、200 ファイルまでです');
    expect(root.querySelector('dialog')).not.toBeNull();
    fail = false;
    await user.click(dialog.getByRole('button', { name: '取り込む（1 件）' }));
    await waitFor(() => expect(root.querySelector('dialog')).toBeNull());
  });

  test('プレビューの失敗・形の違う応答は、モーダルの中に出す。取り込めない', async () => {
    const user = upload();
    const { fetch } = setup(() => json({ ok: true, imported: 1 }));
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    await pick(user, dialog, [file('a.md')]);
    expect(await dialog.findByRole('alert')).toHaveTextContent('応答の形が、想定と違います');
    expect(dialog.getByRole('button', { name: '取り込む' })).toBeDisabled();
  });

  test('選んだあとのやめるは、確認する（取り込まずに閉じる）。フォーカスは、ボタンに戻る', async () => {
    const user = upload();
    const { fetch, calls } = setup();
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const dialog = await open(root, user);
    await pick(user, dialog, [file('a.md')]);
    await dialog.findByRole('button', { name: '取り込む（1 件）' });
    await user.click(dialog.getByRole('button', { name: 'やめる' }));
    expect(dialog.getByText(/入力した内容は、消えます/)).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'やめる（入力が消えます）' }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(within(root).getByRole('button', { name: '回答ファイルを取り込む' })).toHaveFocus();
    expect(calls.filter((c) => c.method === 'POST' && !bodyOf(c).dryRun)).toEqual([]);
  });
});

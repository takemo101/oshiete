// @vitest-environment jsdom
// 回答の詳細（モーダル）：質問ごとのカード・前後の移動・URL・削除・定義が読めないときの縮退。
import fs from 'node:fs';
import path from 'node:path';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { survey } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', name), 'utf8'));
const definition = fixture('survey.v1.json');
const baseDoc = fixture('answers.v1.json');

/** 1 件分の回答ファイルを、いくつかの質問だけ書き換えて作る */
const docWith = (changes: Record<string, Record<string, unknown>>, extra: Record<string, unknown> = {}) => ({
  ...baseDoc,
  ...extra,
  answers: (baseDoc.answers as Record<string, unknown>[]).map((e) =>
    typeof e.id === 'string' && changes[e.id] !== undefined ? { ...e, ...changes[e.id] } : e,
  ),
});

const row = (rid: string, doc: unknown, extra: Record<string, unknown> = {}) => ({
  rid,
  status: 'submitted',
  updatedAt: '2026-12-03T10:00:00.000Z',
  submittedAt: '2026-12-03T10:00:00.000Z',
  doc,
  ...extra,
});

const ID = 'fixture-all';
const rows = [
  row('imp_a1', baseDoc),
  row('imp_b2', docWith({ freq: { value: 'o1', text: '毎日' } }, { respondent: { name: '<b>佐藤</b>' } })),
  row('imp_c3', docWith({}, { status: 'partial' }), { status: 'partial', submittedAt: null }),
];

const setup = (
  overrides: { survey?: unknown; rows?: unknown[]; summary?: Record<string, unknown> } = {},
  hash = `#/s/${ID}/responses`,
) => {
  const fake = fakeFetch(
    route('GET', '/api/admin/surveys', json([survey({ id: ID, ...overrides.summary })])),
    route(
      'GET',
      `/api/admin/surveys/${ID}/responses`,
      json({
        survey: 'survey' in overrides ? overrides.survey : definition,
        hash: 'h',
        share: 'distribute',
        responses: overrides.rows ?? rows,
      }),
    ),
    route('DELETE', `/api/admin/surveys/${ID}/responses/imp_b2`, json({ ok: true })),
  );
  return { ...fake, mounted: mount(fake.fetch, hash) };
};

const openRow = async (root: HTMLElement, user: ReturnType<typeof userEvent.setup>, index: number) => {
  await user.click(within(root).getAllByRole('link', { name: '見る' })[index] as HTMLElement);
  return await within(root).findByRole('dialog');
};

describe('回答の詳細：質問ごとのカード', () => {
  test('「見る」で、大きめのモーダル。回答者・状態・取り込みの印・質問ごとのカード（番号・題・状態のタグ）', async () => {
    const user = userEvent.setup();
    const { mounted } = setup();
    const { root } = await mounted;
    const dialog = await openRow(root, user, 0);
    expect(dialog).toHaveClass('modal-lg');
    expect(dialog).toHaveAccessibleName('回答 imp_a1');
    const view = within(dialog);
    expect(view.getByText('提出済み')).toBeInTheDocument();
    expect(view.getByText('取り込み')).toBeInTheDocument();
    expect(view.getByText(/回答者の名前（本人の入力）：山田/)).toBeInTheDocument();
    const cards = [...dialog.querySelectorAll<HTMLElement>('.answer-card')];
    expect(cards).toHaveLength(13); // 説明（info）は、質問ではないので、出さない
    expect(cards[0]).toHaveTextContent('1頻度');
    expect(cards[0]).toHaveTextContent('回答済み');
    expect(view.getByText('基本')).toBeInTheDocument(); // 節の見出し
  });

  test('種類ごとの見せ方：段階のメーター・はい／いいえ・順位・配分・行列・リスト・日付・比較（意見とピンの本文）・「答えたくない」・未回答', async () => {
    const user = userEvent.setup();
    const { mounted } = setup();
    const { root } = await mounted;
    const dialog = await openRow(root, user, 0);
    const card = (id: string): HTMLElement => dialog.querySelector(`[data-question="${id}"]`) as HTMLElement;
    expect(within(card('sat')).getByRole('meter')).toHaveAttribute('aria-valuetext', '5 / 5（満足）');
    expect(card('ok')).toHaveTextContent('はい！');
    expect(card('rk').querySelectorAll('.av-badge')).toHaveLength(2);
    expect(card('al').querySelector('.av-stack')).not.toBeNull();
    expect(card('al')).toHaveTextContent('開発70%');
    expect(within(card('mx')).getByRole('table')).toBeInTheDocument();
    expect(card('ls').querySelector('ol')).not.toBeNull();
    expect(card('when')).toHaveTextContent('2025年4月1日');
    expect(card('ui')).toHaveTextContent('シンプルすぎる'); // 案ごとの意見
    expect(card('ui')).toHaveTextContent('ロゴが小さい'); // ピンの本文
    expect(card('ui')).toHaveTextContent('案 A・画像 2');
    expect(card('age')).toHaveTextContent('答えたくない');
    expect(card('age').querySelector('.av')).toBeNull();
    expect(card('ui2')).toHaveTextContent('未回答');
  });

  test('途中の回答は、警告の調子と、理由（入力の誤り）を出す', async () => {
    const user = userEvent.setup();
    const bad = row(
      'imp_d4',
      docWith({ age: { status: 'partial', value: 'abc', text: 'abc', invalid: '数値で入れてください' } }),
    );
    const { mounted } = setup({ rows: [bad] });
    const { root } = await mounted;
    const dialog = await openRow(root, user, 0);
    const card = dialog.querySelector('[data-question="age"]') as HTMLElement;
    expect(card).toHaveClass('tone-danger');
    expect(card).toHaveTextContent('入力の誤り');
    expect(card).toHaveTextContent('理由：数値で入れてください');
  });

  test('回答者の書いた文字（名前・自由記述）は、文字のまま。長い文は折りたたむ', async () => {
    const user = userEvent.setup();
    const evil = `<script>alert(1)</script>${'長い感想。'.repeat(80)}`;
    const { mounted } = setup({
      rows: [
        row(
          'imp_e5',
          docWith({ memo: { value: evil, text: evil } }, { respondent: { name: '<img src=x onerror=alert(1)>' } }),
        ),
      ],
    });
    const { root } = await mounted;
    const dialog = await openRow(root, user, 0);
    expect(dialog.querySelector('script, img')).toBeNull();
    expect(dialog.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(dialog.textContent).toContain('<script>alert(1)</script>');
    const memo = dialog.querySelector('[data-question="memo"]') as HTMLElement;
    await user.click(within(memo).getByRole('button', { name: '続きを読む' }));
    expect(within(memo).getByRole('button', { name: '閉じる' })).toBeInTheDocument();
  });
});

describe('回答の詳細：前後の移動・URL・閉じる', () => {
  test('次へ・前へ（ボタンと ←→ のキー）：中身と URL が変わる。端では、押せない', async () => {
    const user = userEvent.setup();
    const { mounted } = setup();
    const { root } = await mounted;
    const dialog = await openRow(root, user, 0);
    const view = within(dialog);
    expect(view.getByRole('button', { name: /前の回答/ })).toBeDisabled();
    expect(view.getByText('1 / 3')).toBeInTheDocument();
    await user.click(view.getByRole('button', { name: /次の回答/ }));
    expect(dialog).toHaveAccessibleName('回答 imp_b2');
    expect(window.location.hash).toBe(`#/s/${ID}/responses/imp_b2`);
    expect(view.getByText(/回答者の名前（本人の入力）：<b>佐藤<\/b>/)).toBeInTheDocument();
    expect(view.getByRole('button', { name: /次の回答/ })).toHaveFocus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(dialog).toHaveAccessibleName('回答 imp_c3');
    expect(view.getByRole('button', { name: /次の回答/ })).toBeDisabled();
    expect(view.getByText('途中')).toBeInTheDocument();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(dialog).toHaveAccessibleName('回答 imp_a1');
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(dialog).toHaveAccessibleName('回答 imp_a1'); // 先頭より前には、行かない
  });

  test('閉じる（Esc・閉じる・背景）：一覧の URL に戻り、フォーカスは、その回答の「見る」に戻る', async () => {
    const user = userEvent.setup();
    const { mounted } = setup();
    const { root } = await mounted;
    await openRow(root, user, 0);
    await user.click(within(root).getByRole('button', { name: /次の回答/ }));
    root.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('dialog')).toBeNull();
    expect(window.location.hash).toBe(`#/s/${ID}/responses`);
    expect(within(root).getAllByRole('link', { name: '見る' })[1]).toHaveFocus();
    await openRow(root, user, 2);
    await user.click(within(root).getByRole('button', { name: '閉じる' }));
    expect(root.querySelector('dialog')).toBeNull();
    await openRow(root, user, 0);
    await user.click(root.querySelector('dialog') as HTMLElement);
    expect(root.querySelector('dialog')).toBeNull();
  });

  test('URL（#/s/…/responses/<rid>）から直接開ける。ない rid は、見つからないと言う', async () => {
    const { mounted } = setup({}, `#/s/${ID}/responses/imp_b2`);
    const { root } = await mounted;
    expect(await within(root).findByRole('dialog', { name: '回答 imp_b2' })).toBeInTheDocument();
    document.body.replaceChildren();
    const other = await setup({}, `#/s/${ID}/responses/zzz`).mounted;
    expect(within(other.root).getByText(/見つかりません/)).toBeInTheDocument();
    expect(other.root.querySelector('dialog')).toBeNull();
  });
});

describe('回答の詳細：削除・共同回答', () => {
  test('詳細から削除：確認が先（重なって開く）。実行すると、一覧に戻って知らせる', async () => {
    const user = userEvent.setup();
    const { mounted, calls } = setup();
    const { root } = await mounted;
    await openRow(root, user, 1);
    await user.click(within(root).getByRole('button', { name: 'この回答を削除' }));
    const confirm = within(await within(root).findByRole('dialog', { name: /を削除する/ }));
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
    await user.click(confirm.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1));
    await waitFor(() => expect(root.querySelector('dialog')).toBeNull());
    expect(window.location.hash).toBe(`#/s/${ID}/responses`);
  });

  test('共同回答は、削除の操作を出さず、理由を出す', async () => {
    const user = userEvent.setup();
    const { mounted } = setup({
      summary: { share: 'collaborate' },
      rows: [row('room', baseDoc, { contributors: ['田中', '鈴木'] })],
    });
    const { root } = await mounted;
    const dialog = await openRow(root, user, 0);
    expect(dialog).toHaveAccessibleName('共同回答');
    expect(within(dialog).queryByRole('button', { name: 'この回答を削除' })).toBeNull();
    expect(within(dialog).getByText(/管理画面から削除できません/)).toBeInTheDocument();
    expect(within(dialog).getByText(/書いた人：田中、鈴木/)).toBeInTheDocument();
  });
});

describe('定義が読めないときの縮退', () => {
  test.each([
    ['定義が壊れている', { id: 'x' }],
    ['定義がない', undefined],
  ])('%s：質問の題と、書き出された文字で出す（壊れない）', async (_, bad) => {
    const user = userEvent.setup();
    const { mounted } = setup({ survey: bad });
    const { root } = await mounted;
    const dialog = await openRow(root, user, 0);
    expect(within(dialog).getByText(/定義を読めなかったため/)).toBeInTheDocument();
    const cards = [...dialog.querySelectorAll<HTMLElement>('.answer-card')];
    expect(cards.length).toBeGreaterThan(0);
    const freq = dialog.querySelector('[data-question="freq"]') as HTMLElement;
    expect(freq).toHaveTextContent('頻度');
    expect(freq.querySelector('.qnum')).toBeNull(); // 番号は、定義から
    expect(dialog.querySelector('[data-question="memo"]')).toHaveTextContent('1 行目');
    expect(dialog.querySelector('[data-question="age"]')).toHaveTextContent('答えたくない');
    expect(dialog.querySelector('[role="meter"]')).toBeNull(); // 種類ごとの見せ方は、定義がないとできない
  });
});

describe('回答一覧の抜粋', () => {
  test('自由記述を 1 件、題つきで出す。答えた数も言う', async () => {
    const { mounted } = setup();
    const { root } = await mounted;
    const first = root.querySelector('.response-row') as HTMLElement;
    expect(first.querySelector('.snippet')).toHaveTextContent('自由に：1 行目 ```js x ```');
    expect(first).toHaveTextContent('11 / 13 問');
  });
});

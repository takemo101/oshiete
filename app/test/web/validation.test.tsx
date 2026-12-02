// @vitest-environment jsdom
// 入力の形の誤り：「次へ」で進めない・入力欄の下に理由を出す（離れたとき・「次へ」のあと）・完了を押せない。
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { QuestionId } from '../../src/shared';
import { createHarness, installBrowserFakes, renderApp, surveyOf } from './support';

const FORM = {
  id: 'form',
  title: '連絡先',
  layout: 'question',
  sections: [
    {
      title: '連絡先',
      questions: [
        { id: 'mail', type: 'text', title: 'メールアドレス', inputType: 'email' },
        { id: 'memo', type: 'text', title: 'メモ', minLength: 5 },
        { id: 'last', type: 'text', title: '最後' },
      ],
    },
  ],
} as const;

const id = (s: string) => s as QuestionId;
const EMAIL_REASON = 'メールアドレスの形式（例：name@example.com）で入力してください';

function boot() {
  installBrowserFakes();
  const { store } = createHarness(surveyOf(FORM));
  store.getState().start();
  renderApp(store);
  return { store, user: userEvent.setup() };
}
const next = () => screen.getByRole('button', { name: '次へ' });

describe('メールの形式', () => {
  beforeEach(() => installBrowserFakes());

  it('入力しながらは出さず、入力欄を離れたとき（blur）に、理由を赤で出す。直すと消える', async () => {
    const { user } = boot();
    const input = screen.getByRole('textbox', { name: 'メールアドレス' });
    await user.type(input, 'abc');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-invalid');
    await user.tab();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(EMAIL_REASON);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', alert.id);
    await user.clear(input);
    await user.type(input, 'name@example.com');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('形が誤っていると、必須でなくても「次へ」で進まず、理由を出す。直すと進める', async () => {
    const { store, user } = boot();
    await user.type(screen.getByRole('textbox', { name: 'メールアドレス' }), 'abc');
    await user.click(next());
    expect(store.getState().cur).toBe('mail');
    expect(store.getState().errors.mail).toBe(EMAIL_REASON);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(EMAIL_REASON);
    await user.type(screen.getByRole('textbox', { name: 'メールアドレス' }), '@example.com');
    expect(store.getState().errors).toEqual({});
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(next());
    expect(store.getState().cur).toBe('memo');
  });

  it('空欄は誤りではない：進める', async () => {
    const { store, user } = boot();
    await user.click(next());
    expect(store.getState().cur).toBe('memo');
  });

  it('「わからない」にすると、値が残っていても進める', async () => {
    const { store, user } = boot();
    await user.type(screen.getByRole('textbox', { name: 'メールアドレス' }), 'abc');
    await user.click(screen.getByRole('button', { name: 'わからない' }));
    await user.click(next());
    expect(store.getState().cur).toBe('memo');
  });

  it('左の一覧から飛んでも、確認画面の「完了」は、誤りが直るまで押せない。直す質問を示す', async () => {
    const { store, user } = boot();
    await user.type(screen.getByRole('textbox', { name: 'メールアドレス' }), 'abc');
    store.getState().jumpTo(id('last'));
    store.getState().goToReview();
    expect(await screen.findByRole('button', { name: '完了' })).toBeDisabled();
    const alert = screen.getByText(/入力の形が正しくないものが 1 問あります/).closest('[role="alert"]');
    if (!(alert instanceof HTMLElement)) throw new Error('警告がありません');
    expect(within(alert).getByText(EMAIL_REASON, { exact: false })).toBeInTheDocument();
    store.getState().finish();
    expect(store.getState().screen).toBe('review');
    await user.click(within(alert).getByRole('button', { name: /メールアドレス/ }));
    await user.clear(screen.getByRole('textbox', { name: 'メールアドレス' }));
    await user.type(screen.getByRole('textbox', { name: 'メールアドレス' }), 'a@b.co');
    await user.click(screen.getByRole('button', { name: '確認に戻る' }));
    expect(await screen.findByRole('button', { name: '完了' })).toBeEnabled();
  });
});

describe('途中の理由', () => {
  beforeEach(() => installBrowserFakes());

  it('途中（まだ残りがある）なら、入力した直後から、理由をやわらかく出す。満たすと消える', async () => {
    const { store, user } = boot();
    store.getState().jumpTo(id('memo'));
    const input = await screen.findByRole('textbox', { name: 'メモ' });
    await user.type(input, 'ab');
    expect(screen.getByRole('status')).toHaveTextContent('5 字以上で書いてください');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.type(input, 'cde');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

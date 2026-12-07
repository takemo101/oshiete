// @vitest-environment jsdom
// ヘッダーの、ログイン中の名前（`GET /api/admin/whoami`）と、認証が使えないとき（503）の穏やかな案内。
import { within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { survey, XSS_TITLE } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const list = route('GET', '/api/admin/surveys', json([survey()]));
const header = (root: HTMLElement): HTMLElement => {
  const hd = root.querySelector<HTMLElement>('header');
  if (hd === null) throw new Error('ヘッダーがありません');
  return hd;
};

describe('ヘッダーの名前', () => {
  test('access：メールアドレスと「Access」の印', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/whoami', json({ auth: 'access', user: 'alice@example.com' })),
      list,
    );
    const { root } = await mount(fetch);
    expect(within(header(root)).getByText('alice@example.com')).toBeInTheDocument();
    expect(within(header(root)).getByText('Access')).toBeInTheDocument();
  });

  test('basic：ユーザー名だけ（印はない）', async () => {
    const { fetch } = fakeFetch(route('GET', '/api/admin/whoami', json({ auth: 'basic', user: 'admin' })), list);
    const { root } = await mount(fetch);
    expect(within(header(root)).getByText('admin')).toBeInTheDocument();
    expect(within(header(root)).queryByText('Access')).toBeNull();
  });

  test('名前は文字として出す（HTML は、要素にならない）', async () => {
    const { fetch } = fakeFetch(route('GET', '/api/admin/whoami', json({ auth: 'access', user: XSS_TITLE })), list);
    const { root } = await mount(fetch);
    expect(root.querySelector('img')).toBeNull();
    expect(within(header(root)).getByText(XSS_TITLE)).toBeInTheDocument();
  });

  test('取れない（旧い Worker の 404・形が違う）：名前を出さず、一覧は使える', async () => {
    for (const reply of [json({ ok: false }, 404), json({ auth: 'oauth', user: 'x' }), json({ auth: 'access' })]) {
      const { fetch } = fakeFetch(route('GET', '/api/admin/whoami', reply), list);
      const { root } = await mount(fetch);
      expect(header(root).querySelector('.who')?.textContent).toBe('');
      expect(await within(root).findByRole('link', { name: 'カフェの感想' })).toBeInTheDocument();
    }
  });
});

describe('認証が使えない（503）', () => {
  test('穏やかな案内と、サーバーの理由（1 行）を出す', async () => {
    const unavailable = json(
      { ok: false, kind: 'auth-unavailable', error: 'oshiete: OSHIETE_ACCESS_AUD が設定されていません' },
      503,
    );
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/whoami', unavailable),
      route('GET', '/api/admin/surveys', unavailable),
    );
    const { root } = await mount(fetch);
    const alert = within(root).getByRole('alert');
    expect(alert).toHaveTextContent('まだ使える状態ではありません');
    expect(alert).toHaveTextContent('OSHIETE_ACCESS_AUD が設定されていません');
  });

  test('401：ログインし直す案内（Basic のダイアログを前提にしない）', async () => {
    const { fetch } = fakeFetch(route('GET', '/api/admin/surveys', json({ ok: false }, 401)));
    const { root } = await mount(fetch);
    expect(within(root).getByRole('alert')).toHaveTextContent('ログインし直してください');
  });
});

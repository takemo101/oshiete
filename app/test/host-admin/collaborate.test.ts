// @vitest-environment jsdom
// 共同回答（`share:"collaborate"`）：「配布」でなく「共同回答」・人数でなく「共同回答 1 件」・書いた人の名前（`contributors`）。
import { within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { aggregate, responses, survey } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const room = (overrides: Record<string, unknown> = {}) =>
  survey({ share: 'collaborate', respondents: { total: 1, submitted: 1, partial: 0 }, ...overrides });

const roomResponses = (contributors: unknown) => ({
  ...responses,
  share: 'collaborate',
  responses: [{ ...responses.responses[0], rid: 'room', contributors }],
});

describe('共同回答の管理画面', () => {
  test('一覧：「共同回答」と、「共同回答 1 件」（人数・割合の棒は出さない）', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey({ id: 'd', title: 'カフェ（みんなに送る）' }), room()])),
    );
    const { root } = await mount(fetch);
    const [distribute, collaborate] = ['d', 'cafe'].map((id) =>
      within(root.querySelector(`[data-survey="${id}"]`) as HTMLElement),
    );
    expect(distribute?.getByText('配布')).toBeInTheDocument();
    expect(collaborate?.getByText('共同回答')).toBeInTheDocument();
    expect(collaborate?.queryByText('配布')).toBeNull();
    expect(collaborate?.getByText('共同回答 1 件')).toBeInTheDocument();
    expect(collaborate?.queryByRole('img')).toBeNull();
  });

  test('回答一覧：書いた人の名前（新しい順）が出る。rid ではなく「共同回答」。名前は、文字のまま', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([room()])),
      route('GET', '/api/admin/surveys/cafe/responses', json(roomResponses(['田中', '<b>鈴木</b>']))),
    );
    const { root } = await mount(fetch, '#/s/cafe/responses');
    const row = root.querySelector('.response-row') as HTMLElement;
    expect(row).toHaveTextContent('共同回答');
    expect(row).toHaveTextContent('書いた人：田中、<b>鈴木</b>');
    expect(row.querySelector('b')).toBeNull();
    expect(row).not.toHaveTextContent('room');
  });

  test('contributors が、無い・形が違うときも、回答一覧は読める（名前だけが、出ない）', async () => {
    for (const bad of [undefined, 'x', [1, null, '', '田中']]) {
      const { fetch } = fakeFetch(
        route('GET', '/api/admin/surveys', json([room()])),
        route('GET', '/api/admin/surveys/cafe/responses', json(roomResponses(bad))),
      );
      const { root } = await mount(fetch, '#/s/cafe/responses');
      const row = root.querySelector('.response-row') as HTMLElement;
      expect(row).toBeTruthy();
      if (Array.isArray(bad)) expect(row).toHaveTextContent('書いた人：田中');
      else expect(row).not.toHaveTextContent('書いた人');
      document.body.replaceChildren();
    }
  });

  test('集計の頭：「共同回答」と「共同回答 1 件」・状態。提出率は、出さない', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([room()])),
      route(
        'GET',
        '/api/admin/surveys/cafe/aggregate',
        json({ ...aggregate, respondents: { total: 1, submitted: 1, partial: 0 } }),
      ),
    );
    const { root } = await mount(fetch, '#/s/cafe/aggregate');
    const head = root.querySelector('.survey-head') as HTMLElement;
    expect(within(head).getByText('共同回答', { selector: '.meta-item' })).toBeInTheDocument();
    expect(within(head).getByText('共同回答', { selector: 'dt' }).nextElementSibling).toHaveTextContent('1件');
    expect(within(head).getByText('状態', { selector: 'dt' }).nextElementSibling).toHaveTextContent('提出済み');
    expect(within(head).queryByText('提出率')).toBeNull();
    expect(root.querySelector('.quote-by')).toHaveTextContent('共同回答');
    expect(root.querySelector('.quote-by')).not.toHaveTextContent('回答者');
  });
});

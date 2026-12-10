// @vitest-environment jsdom
import { within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { aggregate, survey } from './fixtures';
import { fakeFetch, json, mount, route } from './support';

afterEach(() => document.body.replaceChildren());

const api = () =>
  fakeFetch(
    route('GET', '/api/admin/surveys', json([survey()])),
    route('GET', '/api/admin/surveys/cafe/aggregate', json(aggregate)),
  );

describe('集計', () => {
  test('棒は、文字の値つきの role=img で、aria-label に 1 文で持つ', async () => {
    const { fetch } = api();
    const { root } = await mount(fetch, '#/s/cafe/aggregate');
    const q1 = root.querySelector('[data-question="q1"]') as HTMLElement;
    const bars = within(q1).getAllByRole('img');
    expect(bars.map((b) => b.getAttribute('aria-label'))).toEqual([
      'コーヒー：2 人（66.7%）',
      '紅茶：1 人（33.3%）',
      '水：0 人（0%）',
    ]);
    expect(bars[0]?.querySelector<HTMLElement>('.bar-fill')?.style.width).toBe('66.7%');
    expect(bars[2]?.querySelector<HTMLElement>('.bar-fill')?.style.width).toBe('0%');
  });

  test('分布は数の順・平均と中央値・わからない・未回答の人数', async () => {
    const { fetch } = api();
    const { root } = await mount(fetch, '#/s/cafe/aggregate');
    const q2 = root.querySelector('[data-question="q2"]') as HTMLElement;
    expect(
      within(q2)
        .getAllByRole('img')
        .map((b) => b.getAttribute('aria-label')?.split('：')[0]),
    ).toEqual(['1', '2', '3', '4', '5', '10']);
    expect(within(q2).getByText('平均').nextElementSibling).toHaveTextContent('4.5');
    expect(within(q2).getByText('中央値').nextElementSibling).toHaveTextContent('4');
    expect(q2).toHaveTextContent('わからない 1 人');
  });

  test('表（matrix）・回答なし・見出しの人数', async () => {
    const { fetch } = api();
    const { root } = await mount(fetch, '#/s/cafe/aggregate');
    const q3 = root.querySelector('[data-question="q3"]') as HTMLElement;
    expect(within(q3).getByRole('rowheader', { name: '朝' })).toBeInTheDocument();
    expect(within(q3).getByRole('columnheader', { name: '多い' })).toBeInTheDocument();
    expect(root.querySelector('[data-question="q4"]')).toHaveTextContent('まだ、回答がありません');
    expect(within(root).getByText('回答者', { selector: 'dt' }).nextElementSibling).toHaveTextContent('3人');
    expect(within(root).getByText('提出率', { selector: 'dt' }).nextElementSibling).toHaveTextContent('67%');
    expect(within(root).getByRole('link', { name: 'CSV をダウンロード' })).toHaveAttribute(
      'href',
      '/api/admin/surveys/cafe/table.csv',
    );
  });

  test('自由記述は、HTML でも文字のまま（要素にならない）。改行は残る', async () => {
    const { fetch } = api();
    const { root } = await mount(fetch, '#/s/cafe/aggregate');
    expect(root.querySelector('script, b')).toBeNull();
    expect(root.textContent).toContain('<b onclick=alert(1)>豆乳</b>');
    expect(root.textContent).toContain('1 行目\n<script>alert(1)</script>');
    const q1 = root.querySelector('[data-question="q1"]') as HTMLElement;
    expect(q1).toHaveTextContent('「その他」');
  });

  test('集計の取得に失敗したら、頭は出して、失敗を出す', async () => {
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route('GET', '/api/admin/surveys/cafe/aggregate', json({ ok: false, error: '集計できません' }, 500)),
    );
    const { root } = await mount(fetch, '#/s/cafe/aggregate');
    expect(within(root).getByRole('heading', { level: 2 })).toHaveTextContent('カフェの感想');
    expect(within(root).getByRole('alert')).toHaveTextContent('集計できません');
  });
});

describe('集計の自由記述：引用の形', () => {
  test('取り込んだ回答（rid が imp_）には、「取り込み」の印。長い文は折りたたみ、文字のまま', async () => {
    const long = `<b onclick=alert(1)>${'長い感想。'.repeat(80)}`;
    const imported = {
      ...aggregate,
      questions: aggregate.questions.map((q, i) =>
        i === 0 ? { ...q, texts: [{ respondent: 'imp_0123', kind: 'answer', text: long }, ...q.texts] } : q,
      ),
    };
    const { fetch } = fakeFetch(
      route('GET', '/api/admin/surveys', json([survey()])),
      route('GET', '/api/admin/surveys/cafe/aggregate', json(imported)),
    );
    const { root } = await mount(fetch, '#/s/cafe/aggregate');
    const quotes = [...root.querySelectorAll<HTMLElement>('[data-question="q1"] .quote')];
    expect(quotes[0]).toHaveTextContent('取り込み');
    expect(quotes[1]).not.toHaveTextContent('取り込み');
    expect(quotes[0]?.querySelector('.av-quote')).toHaveClass('is-folded');
    expect(quotes[0]?.querySelector('b')).toBeNull();
    expect(quotes[0]?.textContent).toContain('<b onclick=alert(1)>');
  });
});

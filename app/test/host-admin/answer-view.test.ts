// @vitest-environment jsdom
// 回答の見せ方（AnswerView → DOM）：種類ごとの形・読み上げ（aria）・比率・折りたたみ・文字の扱い。
import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { renderAnswerView } from '../../src/host-admin/parts/answer-view';
import type { AnswerView } from '../../src/shared/answers';

afterEach(() => document.body.replaceChildren());

const show = (view: AnswerView): HTMLElement => {
  const node = renderAnswerView(view);
  document.body.append(node);
  return node;
};

const XSS = '<img src=x onerror=alert(1)><script>alert(1)</script>';

describe('選択（chips）', () => {
  test('選んだものをチップで。「その他」は破線の印と、内容の引用', () => {
    const node = show({
      kind: 'chips',
      multiple: true,
      items: [
        { label: 'A', other: false },
        { label: 'その他', other: true },
      ],
      other: '独自の機能',
    });
    const items = within(node).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['A', '「その他」']);
    expect(items[1]).toHaveClass('is-other');
    expect(within(node).getByText('2 件を選択')).toBeInTheDocument();
    expect(within(node).getByText('独自の機能')).toBeInTheDocument();
  });

  test('1 つだけ選ぶ質問は、件数を言わない', () => {
    const node = show({ kind: 'chips', multiple: false, items: [{ label: 'A', other: false }], other: undefined });
    expect(node.textContent).not.toContain('件を選択');
  });
});

describe('はい／いいえ（bool）', () => {
  test('はい＝✓と文字（緑の調子）・いいえ＝✕と文字（落ち着いた調子）。色だけに頼らない', () => {
    const yes = show({ kind: 'bool', value: true, label: 'はい！', tone: 'positive' });
    expect(yes.querySelector('.av-bool')).toHaveClass('is-positive');
    expect(yes.querySelector('svg')).not.toBeNull();
    expect(yes).toHaveTextContent('はい！');
    document.body.replaceChildren();
    const no = show({ kind: 'bool', value: false, label: 'いいえ', tone: 'neutral' });
    expect(no.querySelector('.av-bool')).toHaveClass('is-neutral');
    expect(no.querySelector('svg')).not.toBeNull();
    expect(no).toHaveTextContent('いいえ');
  });
});

describe('段階（meter）', () => {
  const view: AnswerView = {
    kind: 'meter',
    min: 1,
    max: 5,
    value: 4,
    position: 0.75,
    valueLabel: '満足',
    minLabel: '不満',
    maxLabel: '大満足',
  };

  test('role=meter と値・範囲・読み上げの文。「4 / 5（満足）」と両端のラベルも、文字で出す', () => {
    show(view);
    const meter = within(document.body).getByRole('meter');
    expect(meter).toHaveAttribute('aria-valuemin', '1');
    expect(meter).toHaveAttribute('aria-valuemax', '5');
    expect(meter).toHaveAttribute('aria-valuenow', '4');
    expect(meter).toHaveAttribute('aria-valuetext', '4 / 5（満足）');
    expect(meter).toHaveTextContent('4 / 5（満足）');
    expect(meter).toHaveTextContent('1：不満');
    expect(meter).toHaveTextContent('5：大満足');
  });

  test('目盛りは段階の数だけ。選んだ位置は、割合で置く', () => {
    const node = show(view);
    expect(node.querySelectorAll('.av-tick')).toHaveLength(5);
    expect((node.querySelector('.av-mark') as HTMLElement).style.left).toBe('75%');
    expect((node.querySelector('.av-meter-fill') as HTMLElement).style.width).toBe('75%');
  });

  test('呼び名がなければ「4 / 5」だけ', () => {
    const node = show({ ...view, valueLabel: undefined, minLabel: undefined, maxLabel: undefined } as AnswerView);
    expect(within(document.body).getByRole('meter')).toHaveAttribute('aria-valuetext', '4 / 5');
    expect(node.querySelector('.av-meter-ends')).toBeNull();
  });
});

describe('順位（ranking）', () => {
  test('順位のバッジ（1・2・3）の縦の並びと、「順位なし」', () => {
    const node = show({ kind: 'ranking', ranked: ['見た目', '速さ', '安さ'], rest: ['色'] });
    const rows = within(node).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual(['1見た目', '2速さ', '3安さ']);
    expect(node.querySelectorAll('.av-badge')).toHaveLength(3);
    expect(within(node).getByText('順位なし')).toBeInTheDocument();
    expect(node).toHaveTextContent('色');
  });
});

describe('配分（shares）', () => {
  const view: AnswerView = {
    kind: 'shares',
    unit: '%',
    total: 100,
    sum: 100,
    items: [
      { label: '開発', swatch: 0, value: 70, ratio: 0.7 },
      { label: '運用', swatch: 1, value: 30, ratio: 0.3 },
      { label: '予備', swatch: 2, value: 0, ratio: 0 },
    ],
  };

  test('積み上げバーの比率・凡例の数値・項目ごとの細いバー・読み上げの 1 文', () => {
    const node = show(view);
    const stack = node.querySelector('.av-stack') as HTMLElement;
    expect(stack).toHaveAttribute('aria-label', '配分：開発 70%、運用 30%');
    const segs = [...stack.querySelectorAll<HTMLElement>('.av-seg')];
    expect(segs).toHaveLength(2); // 0 の項目は、バーに出さない
    expect(segs.map((s) => Number(s.style.flexGrow))).toEqual([0.7, 0.3]);
    const legend = within(node).getAllByRole('listitem');
    expect(legend).toHaveLength(3);
    expect(legend[0]).toHaveTextContent('開発70%');
    expect(legend[2]).toHaveClass('is-zero');
    const bars = [...node.querySelectorAll<HTMLElement>('.av-bar-fill')];
    expect(bars.map((b) => b.style.width)).toEqual(['70%', '30%', '0%']);
    expect(node).toHaveTextContent('合計 100%（目標 100%）');
  });

  test('同じ項目は、バー・凡例・細いバーで、同じ色の番号', () => {
    const node = show(view);
    expect(node.querySelectorAll('.sw-0')).toHaveLength(3);
    expect(node.querySelectorAll('.sw-1')).toHaveLength(3);
  });

  test('合計が目標に届かないときは、残りを破線の枠で示す', () => {
    const node = show({ ...view, sum: 80, items: [{ label: '開発', swatch: 0, value: 80, ratio: 0.8 }] } as AnswerView);
    expect(node.querySelector('.av-seg.is-rest')).not.toBeNull();
    expect(node).toHaveTextContent('合計 80%（目標 100%）');
  });
});

describe('行列（table）', () => {
  const view: AnswerView = {
    kind: 'table',
    multiple: false,
    columns: ['悪い', '良い'],
    rows: [
      { label: '速さ', cells: ['良い'] },
      { label: '見た目', cells: [] },
    ],
  };

  test('行 × 選んだ列の表。選んだセルに ✓ と読み上げの文', () => {
    const node = show(view);
    const table = within(node).getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['', '悪い', '良い']);
    const chosen = [...table.querySelectorAll('td.is-chosen')];
    expect(chosen).toHaveLength(1);
    expect(chosen[0]).toHaveTextContent('選んだ');
    expect(chosen[0]?.querySelector('svg')).not.toBeNull();
  });

  test('狭い画面のため、行ごとに積んだ同じ内容も持つ（答えていない行は「未回答」）', () => {
    const node = show(view);
    const stack = node.querySelector('.av-table-stack') as HTMLElement;
    const rows = within(stack).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('速さ良い');
    expect(rows[1]).toHaveTextContent('見た目未回答');
  });
});

describe('リスト・値・引用', () => {
  test('リスト：番号つき', () => {
    const node = show({ kind: 'list', items: ['遅い', '高い'] });
    expect(node.tagName).toBe('OL');
    expect([...node.children].map((c) => c.textContent)).toEqual(['遅い', '高い']);
  });

  test('数値・日付：大きめの値＋単位', () => {
    const node = show({ kind: 'scalar', text: '12', unit: '歳' });
    expect(node.querySelector('.av-scalar-value')).toHaveTextContent('12');
    expect(node.querySelector('.av-unit')).toHaveTextContent('歳');
  });

  test('自由記述：引用ブロック。Markdown は解釈せず、そのまま（改行も残す）', () => {
    const node = show({ kind: 'quote', text: '# 見出し\n**太字**\n```js\nx\n```' });
    const text = node.querySelector('.av-quote-text') as HTMLElement;
    expect(text.textContent).toBe('# 見出し\n**太字**\n```js\nx\n```');
    expect(node.querySelector('h1, strong, code, pre')).toBeNull();
  });

  test('長い文は折りたたむ（続きを読む／閉じる）。短い文には、押すものがない', async () => {
    const user = userEvent.setup();
    const long = show({ kind: 'quote', text: 'あ'.repeat(400) });
    const quote = long.querySelector('.av-quote') as HTMLElement;
    expect(quote).toHaveClass('is-folded');
    const toggle = within(long).getByRole('button', { name: '続きを読む' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(quote).not.toHaveClass('is-folded');
    expect(within(long).getByRole('button', { name: '閉じる' })).toHaveAttribute('aria-expanded', 'true');
    expect(quote.textContent).toContain('あ'.repeat(400));
    document.body.replaceChildren();
    const short = show({ kind: 'quote', text: '短い' });
    expect(within(short).queryByRole('button')).toBeNull();
  });
});

describe('比較（compare）', () => {
  test('選んだ案のチップ・案ごとの意見（案の名前つき）・ピン（本文つき）', () => {
    const node = show({
      kind: 'compare',
      chosen: ['案 A'],
      opinions: [{ option: '案 B', text: 'シンプルすぎる' }],
      pins: [{ where: '案 A・画像 2', text: 'ロゴが小さい', x: 10, y: 20 }],
    });
    expect(within(node).getByRole('list', { name: '選んだ案' })).toHaveTextContent('案 A');
    expect(node).toHaveTextContent('案ごとの意見（1 件）');
    expect(node).toHaveTextContent('案 Bシンプルすぎる');
    expect(node).toHaveTextContent('ピン（1 件）');
    expect(node).toHaveTextContent('案 A・画像 2ロゴが小さい');
  });

  test('何も選んでいなくても、意見・ピンは出す（選んだ案の欄は、出さない）', () => {
    const node = show({ kind: 'compare', chosen: [], opinions: [{ option: 'Q', text: '意見だけ' }], pins: [] });
    expect(within(node).queryByRole('list', { name: '選んだ案' })).toBeNull();
    expect(node).toHaveTextContent('意見だけ');
  });
});

describe('回答者が書いた文字は、すべて、文字のまま', () => {
  test.each<[string, AnswerView]>([
    ['chips（選択肢・その他）', { kind: 'chips', multiple: false, items: [{ label: XSS, other: false }], other: XSS }],
    ['ranking', { kind: 'ranking', ranked: [XSS], rest: [XSS] }],
    ['shares', { kind: 'shares', unit: XSS, total: 1, sum: 1, items: [{ label: XSS, swatch: 0, value: 1, ratio: 1 }] }],
    ['table', { kind: 'table', multiple: false, columns: [XSS], rows: [{ label: XSS, cells: [XSS] }] }],
    ['list', { kind: 'list', items: [XSS] }],
    ['quote', { kind: 'quote', text: XSS }],
    ['scalar', { kind: 'scalar', text: XSS, unit: XSS }],
    [
      'compare',
      {
        kind: 'compare',
        chosen: [XSS],
        opinions: [{ option: XSS, text: XSS }],
        pins: [{ where: XSS, text: XSS, x: 0, y: 0 }],
      },
    ],
  ])('%s', (_, view) => {
    const node = show(view);
    expect(node.querySelector('img, script, iframe')).toBeNull();
    expect(node.textContent).toContain('<img src=x onerror=alert(1)>');
    for (const el of node.querySelectorAll('*')) {
      expect([...el.attributes].some((a) => a.name.startsWith('on'))).toBe(false);
    }
  });
});

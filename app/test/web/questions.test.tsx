// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { createHarness, installBrowserFakes, renderApp, surveyOf } from './support';

const opt = (id: string, label: string, extra: Record<string, unknown> = {}) => ({ id, label, ...extra });

/** 全部の種類を、1 ページ（layout: all）に並べた定義 */
const ALL = {
  id: 'all-kinds',
  title: '全部の形',
  layout: 'all',
  comments: true,
  sections: [
    {
      title: '全部',
      questions: [
        {
          id: 'one',
          type: 'single',
          title: '1 つ選ぶ',
          required: true,
          recommended: ['b'],
          why: '無難だからです',
          options: [
            opt('a', '案 A', { pros: ['速い'], cons: ['高い'] }),
            opt('b', '案 B'),
            opt('o', 'その他', { other: true }),
          ],
        },
        { id: 'drop', type: 'single', style: 'dropdown', title: 'プルダウン', options: [opt('x', 'X'), opt('y', 'Y')] },
        {
          id: 'many',
          type: 'multi',
          title: '複数',
          max: 2,
          options: [opt('m1', '一'), opt('m2', '二'), opt('m3', '三'), opt('none', '特になし', { exclusive: true })],
        },
        { id: 'yn', type: 'yesno', title: 'はい／いいえ' },
        { id: 'sc', type: 'scale', title: '段階', min: 1, max: 5, labels: ['ひどい', '悪い', '普通', '良い', '最高'] },
        { id: 'stars', type: 'scale', style: 'stars', title: '星', min: 1, max: 5 },
        { id: 'slide', type: 'scale', style: 'slider', title: 'スライダー', min: 0, max: 10 },
        { id: 'txt', type: 'text', title: '1 行', maxLength: 20, allowPass: true },
        { id: 'long', type: 'text', title: '複数行', multiline: true },
        { id: 'num', type: 'number', title: '数値', unit: '人', min: 0, max: 100 },
        { id: 'day', type: 'date', title: '日付' },
        { id: 'rk', type: 'rank', title: '順位', top: 2, options: [opt('r1', 'R1'), opt('r2', 'R2'), opt('r3', 'R3')] },
        {
          id: 'mx',
          type: 'matrix',
          title: '表',
          rows: [opt('row1', '行 1'), opt('row2', '行 2')],
          columns: [opt('c1', '列 1'), opt('c2', '列 2')],
        },
        {
          id: 'mxm',
          type: 'matrix',
          multiple: true,
          title: '表（複数）',
          rows: [opt('row1', '行 1')],
          columns: [opt('c1', '列 1'), opt('c2', '列 2'), opt('c3', '列 3')],
        },
        {
          id: 'al',
          type: 'allocate',
          title: '配分',
          total: 100,
          step: 10,
          unit: '点',
          options: [opt('p', 'P'), opt('q', 'Q')],
        },
        { id: 'ls', type: 'list', title: '箇条書き', max: 3 },
        { id: 'note', type: 'info', title: 'お知らせ', description: '説明文' },
      ],
    },
  ],
} as const;

function setup() {
  installBrowserFakes();
  const { store } = createHarness(surveyOf(ALL));
  store.getState().start();
  renderApp(store);
  const card = (title: string) => {
    const heading = screen.getByRole('heading', { name: new RegExp(`^${title}$`) });
    const section = heading.closest('section');
    if (!section) throw new Error(`質問のカードがありません: ${title}`);
    return within(section);
  };
  const answer = (id: string) => store.getState().sheet.answers[id];
  return { store, card, answer, user: userEvent.setup() };
}

describe('質問の共通部', () => {
  beforeEach(() => installBrowserFakes());

  it('必須は、題の後ろの「*」（読み上げは「必須」）で示し、任意には何も付けない。Q の番号（説明は数えない）が出る', () => {
    const { card } = setup();
    expect(card('1 つ選ぶ').getByText('必須')).toHaveClass('sr-only');
    expect(card('1 つ選ぶ').getByText('*')).toHaveAttribute('aria-hidden', 'true');
    expect(card('プルダウン').queryByText('必須')).toBeNull();
    expect(card('プルダウン').queryByText('*')).toBeNull();
    expect(card('1 つ選ぶ').getByText('Q1')).toBeInTheDocument();
    expect(card('箇条書き').getByText('Q16')).toBeInTheDocument();
    expect(screen.getByText('お知らせ')).toBeInTheDocument();
  });

  it('「わからない」を押すと印が付き、値を選び直すと外れる。もう一度押しても外れる', async () => {
    const { card, answer, user } = setup();
    const unknown = card('1 行').getByRole('button', { name: 'わからない' });
    await user.click(unknown);
    expect(unknown).toHaveAttribute('aria-pressed', 'true');
    expect(answer('txt')).toEqual({ pass: 'unknown' });
    await user.type(card('1 行').getByRole('textbox'), 'あ');
    expect(unknown).toHaveAttribute('aria-pressed', 'false');
    expect(answer('txt')).toEqual({ value: 'あ' });
    await user.click(card('1 行').getByRole('button', { name: '答えたくない' }));
    await user.click(card('1 行').getByRole('button', { name: '答えたくない' }));
    expect(answer('txt')).toEqual({ value: 'あ' });
  });

  it('補足：開いて書くと回答に入り、空白だけなら入らない', async () => {
    const { card, answer, user } = setup();
    await user.click(card('1 つ選ぶ').getByRole('button', { name: '＋ 補足を書く' }));
    const box = card('1 つ選ぶ').getByRole('textbox', { name: '補足' });
    await user.type(box, '  ');
    expect(answer('one')).toBeUndefined();
    await user.type(box, '理由です');
    expect(answer('one')).toEqual({ comment: '  理由です' });
    expect(card('1 つ選ぶ').getByRole('button', { name: '－ 補足を閉じる' })).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('単一選択', () => {
  it('選ぶと値が入る。おすすめの印と理由・メリットデメリットが出る', async () => {
    const { card, answer, user } = setup();
    expect(card('1 つ選ぶ').getByText('★ おすすめ')).toBeInTheDocument();
    expect(card('1 つ選ぶ').getByText('無難だからです')).toBeInTheDocument();
    expect(card('1 つ選ぶ').getByText('速い')).toBeInTheDocument();
    await user.click(card('1 つ選ぶ').getByRole('radio', { name: /案 A/ }));
    expect(answer('one')).toEqual({ value: 'a' });
    expect(card('1 つ選ぶ').getByRole('radio', { name: /案 A/ })).toBeChecked();
    expect(card('1 つ選ぶ').getByRole('radio', { name: /案 B/ })).not.toBeChecked();
  });

  it('「その他」を選ぶと、入力欄が出て、すぐ書ける。別の選択肢にすると消える', async () => {
    const { card, answer, user } = setup();
    await user.click(card('1 つ選ぶ').getByRole('radio', { name: /その他/ }));
    const input = card('1 つ選ぶ').getByRole('textbox', { name: 'その他の内容' });
    expect(input).toHaveFocus();
    await user.keyboard('社内ツール');
    expect(answer('one')).toEqual({ value: 'o', other: '社内ツール' });
    await user.click(card('1 つ選ぶ').getByRole('radio', { name: /案 B/ }));
    expect(card('1 つ選ぶ').queryByRole('textbox', { name: 'その他の内容' })).toBeNull();
    expect(answer('one')).toEqual({ value: 'b' });
  });

  it('ドロップダウン：選ぶと値が入り、「選んでください」で消える', async () => {
    const { card, answer, user } = setup();
    await user.selectOptions(card('プルダウン').getByRole('combobox'), 'y');
    expect(answer('drop')).toEqual({ value: 'y' });
    await user.selectOptions(card('プルダウン').getByRole('combobox'), '');
    expect(answer('drop')).toBeUndefined();
  });

  it('矢印キーで、選択肢の間を移れる', async () => {
    const { card, user } = setup();
    card('1 つ選ぶ').getByRole('radio', { name: /案 A/ }).focus();
    await user.keyboard('{ArrowDown}');
    expect(card('1 つ選ぶ').getByRole('radio', { name: /案 B/ })).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(card('1 つ選ぶ').getByRole('radio', { name: /その他/ })).toHaveFocus();
  });
});

describe('複数選択', () => {
  it('選んだ順ではなく、選択肢の並びの順に入る。もう一度押すと外れる', async () => {
    const { card, answer, user } = setup();
    await user.click(card('複数').getByRole('checkbox', { name: /二/ }));
    await user.click(card('複数').getByRole('checkbox', { name: /一/ }));
    expect(answer('many')).toEqual({ value: ['m1', 'm2'] });
    await user.click(card('複数').getByRole('checkbox', { name: /二/ }));
    expect(answer('many')).toEqual({ value: ['m1'] });
    await user.click(card('複数').getByRole('checkbox', { name: /一/ }));
    expect(answer('many')).toBeUndefined();
  });

  it('上限を超えると、選べず、理由を出す。現在の数も出る', async () => {
    const { card, answer, user } = setup();
    expect(card('複数').getByText('2 個まで選べます。選択中：0 個')).toBeInTheDocument();
    await user.click(card('複数').getByRole('checkbox', { name: /一/ }));
    await user.click(card('複数').getByRole('checkbox', { name: /二/ }));
    await user.click(card('複数').getByRole('checkbox', { name: /三/ }));
    expect(answer('many')).toEqual({ value: ['m1', 'm2'] });
    expect(card('複数').getByText('2 個まで選べます')).toBeInTheDocument();
  });

  it('「特になし」を選ぶと、ほかが外れる。ほかを選ぶと、「特になし」が外れる', async () => {
    const { card, answer, user } = setup();
    await user.click(card('複数').getByRole('checkbox', { name: /一/ }));
    await user.click(card('複数').getByRole('checkbox', { name: /特になし/ }));
    expect(answer('many')).toEqual({ value: ['none'] });
    await user.click(card('複数').getByRole('checkbox', { name: /三/ }));
    expect(answer('many')).toEqual({ value: ['m3'] });
  });
});

describe('はい／いいえ・段階', () => {
  it('はい／いいえ', async () => {
    const { card, answer, user } = setup();
    await user.click(card('はい／いいえ').getByRole('radio', { name: /はい/ }));
    expect(answer('yn')).toEqual({ value: 'yes' });
  });

  it('段階（ラベルつきのボタン）', async () => {
    const { card, answer, user } = setup();
    await user.click(card('段階').getByRole('radio', { name: '4：良い' }));
    expect(answer('sc')).toEqual({ value: 4 });
    expect(card('段階').getByRole('radio', { name: '4：良い' })).toBeChecked();
  });

  it('星：押した数までが点く', async () => {
    const { card, answer, user } = setup();
    await user.click(card('星').getByRole('radio', { name: '3' }));
    expect(answer('stars')).toEqual({ value: 3 });
    expect(card('星').getByText('3 / 5')).toBeInTheDocument();
    expect(card('星').getByRole('radio', { name: '2' })).toHaveClass('on');
    expect(card('星').getByRole('radio', { name: '4' })).not.toHaveClass('on');
  });

  it('スライダー：動かすまでは未回答。動かすと値が入る', () => {
    const { card, answer } = setup();
    expect(card('スライダー').getByText('動かして選んでください')).toBeInTheDocument();
    expect(answer('slide')).toBeUndefined();
    fireEvent.change(card('スライダー').getByRole('slider'), { target: { value: '7' } });
    expect(answer('slide')).toEqual({ value: 7 });
    expect(card('スライダー').getByText('7 / 10')).toBeInTheDocument();
  });
});

describe('自由記述・数値・日付', () => {
  it('1 行：入力した文字が入り、文字数が出る。消すと回答も消える', async () => {
    const { card, answer, user } = setup();
    const input = card('1 行').getByRole('textbox');
    await user.type(input, 'こんにちは');
    expect(answer('txt')).toEqual({ value: 'こんにちは' });
    expect(card('1 行').getByText('5 / 20')).toBeInTheDocument();
    await user.clear(input);
    expect(answer('txt')).toBeUndefined();
  });

  it('複数行：改行も入る', async () => {
    const { card, answer, user } = setup();
    await user.type(card('複数行').getByRole('textbox'), '一行目{Enter}二行目');
    expect(answer('long')).toEqual({ value: '一行目\n二行目' });
  });

  it('数値：入力の途中（「1.」）を消さず、数値で入る。単位と範囲を出す', async () => {
    const { card, answer, user } = setup();
    const input = card('数値').getByRole('spinbutton');
    await user.type(input, '1.');
    expect(input).toHaveValue(1); // 入力の途中の「1.」を、消したり、書き換えたりしない
    await user.type(input, '5');
    expect(answer('num')).toEqual({ value: 1.5 });
    expect(card('数値').getByText('人')).toBeInTheDocument();
    expect(card('数値').getByText('0 〜 100 人 の範囲で入力してください')).toBeInTheDocument();
    await user.clear(input);
    expect(answer('num')).toBeUndefined();
  });

  it('日付', () => {
    const { card, answer } = setup();
    const input = card('日付').getByDisplayValue('');
    fireEvent.change(input, { target: { value: '2026-12-31' } });
    expect(answer('day')).toEqual({ value: '2026-12-31' });
  });
});

describe('順位', () => {
  it('押した順に番号が付き、上位の数までで、超えると理由を出す。↑↓で入れ替え・✕で外せる', async () => {
    const { card, answer, user } = setup();
    await user.click(card('順位').getByRole('checkbox', { name: /R2/ }));
    await user.click(card('順位').getByRole('checkbox', { name: /R1/ }));
    expect(answer('rk')).toEqual({ value: ['r2', 'r1'] });
    await user.click(card('順位').getByRole('checkbox', { name: /R3/ }));
    expect(answer('rk')).toEqual({ value: ['r2', 'r1'] });
    expect(card('順位').getByText(/上位 2 個までです/)).toBeInTheDocument();

    await user.click(card('順位').getByRole('button', { name: '「R1」を上へ' }));
    expect(answer('rk')).toEqual({ value: ['r1', 'r2'] });
    expect(card('順位').getByRole('button', { name: '「R1」を上へ' })).toBeDisabled();
    await user.click(card('順位').getByRole('button', { name: '「R1」を外す' }));
    expect(answer('rk')).toEqual({ value: ['r2'] });
  });
});

describe('表・配分・箇条書き', () => {
  it('表（1 つ選ぶ）：行ごとに、1 つ', async () => {
    const { card, answer, user } = setup();
    const row = within(card('表').getByRole('radiogroup', { name: '行 1' }));
    await user.click(row.getByRole('radio', { name: '列 2' }));
    await user.click(row.getByRole('radio', { name: '列 1' }));
    await user.click(within(card('表').getByRole('radiogroup', { name: '行 2' })).getByRole('radio', { name: '列 2' }));
    expect(answer('mx')).toEqual({ value: { row1: 'c1', row2: 'c2' } });
  });

  it('表（複数）：列の並びの順に入り、外すと行ごと消える', async () => {
    const { card, answer, user } = setup();
    await user.click(card('表（複数）').getByRole('checkbox', { name: '列 3' }));
    await user.click(card('表（複数）').getByRole('checkbox', { name: '列 1' }));
    expect(answer('mxm')).toEqual({ value: { row1: ['c1', 'c3'] } });
    await user.click(card('表（複数）').getByRole('checkbox', { name: '列 3' }));
    await user.click(card('表（複数）').getByRole('checkbox', { name: '列 1' }));
    expect(answer('mxm')).toBeUndefined();
  });

  it('配分：合計を超えない。残りと、合計に達したことを知らせる', async () => {
    const { card, answer, user } = setup();
    expect(card('配分').getByText('残り 100 / 100点')).toBeInTheDocument();
    await user.type(card('配分').getByRole('spinbutton', { name: 'Pの数値（点）' }), '70');
    expect(answer('al')).toEqual({ value: { p: 70 } });
    expect(card('配分').getByText('残り 30 / 100点')).toBeInTheDocument();
    await user.type(card('配分').getByRole('spinbutton', { name: 'Qの数値（点）' }), '90');
    expect(answer('al')).toEqual({ value: { p: 70, q: 30 } });
    expect(card('配分').getByText('合計 100点 になりました ✓')).toBeInTheDocument();
  });

  it('箇条書き：Enter で次の行。空の行は回答に入らない。上限で足せなくなる', async () => {
    const { card, answer, user } = setup();
    const first = card('箇条書き').getByRole('textbox', { name: '1 行目' });
    await user.type(first, 'Excel{Enter}Slack{Enter}');
    expect(answer('ls')).toEqual({ value: ['Excel', 'Slack'] });
    expect(card('箇条書き').getByRole('textbox', { name: '3 行目' })).toHaveFocus();
    await user.type(card('箇条書き').getByRole('textbox', { name: '3 行目' }), 'メール');
    expect(card('箇条書き').getByRole('button', { name: '＋ 行を足す' })).toBeDisabled();
    expect(card('箇条書き').getByText('最大 3 個です')).toBeInTheDocument();
    await user.click(card('箇条書き').getByRole('button', { name: '2 行目を消す' }));
    expect(answer('ls')).toEqual({ value: ['Excel', 'メール'] });
  });
});

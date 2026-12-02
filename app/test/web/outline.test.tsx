// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type AnswerSheet, computeVisible, emptySheet, questionNumbers, type Survey } from '../../src/shared';
import { Outline, type OutlineProps } from '../../src/web/features/outline/Outline';
import { outlineGroups } from '../../src/web/store/navigation';
import { SAMPLE, surveyOf } from './support';

/** ストアを通さず、定義と回答から、一覧に渡す値を作って描く */
function renderOutline(survey: Survey, sheet: AnswerSheet, extra: Partial<OutlineProps> = {}) {
  const visible = computeVisible(survey, sheet);
  const onJump = vi.fn();
  const props: OutlineProps = {
    groups: outlineGroups(survey, visible),
    numbers: questionNumbers(survey, visible),
    sheet,
    current: null,
    screen: 'page',
    progress: { answered: 0, total: 5, requiredMissing: 1, partial: 0 },
    onJump,
    onIntro: vi.fn(),
    onReview: vi.fn(),
    ...extra,
  };
  render(<Outline {...props} />);
  return { onJump, props };
}

const row = (name: RegExp) => screen.getByRole('button', { name });

describe('質問の一覧（Outline）', () => {
  it('回答の状態ごとに、記号と、読み上げ用の文字が付く（色だけに頼らない）', () => {
    const sheet: AnswerSheet = {
      ...emptySheet(),
      answers: {
        tool: { value: 'excel' }, // 回答済み
        pain: { value: ['a', 'b', 'c'] }, // 上限（2 個）を超えている → 途中
        load: { pass: 'unknown' },
        order: { pass: 'declined' },
      },
    };
    renderOutline(surveyOf(SAMPLE), sheet);
    const expectStatus = (title: RegExp, status: string, spoken: string) => {
      const r = row(title);
      expect(r.querySelector('.ol-mark')).toHaveAttribute('aria-hidden', 'true');
      expect(r.querySelector('.ol-mark svg')).toHaveAttribute('data-status', status);
      expect(within(r).getByText(spoken)).toHaveClass('sr-only');
    };
    expectStatus(/何で管理/, 'answered', '回答済み、');
    expectStatus(/困りごと/, 'partial', '途中。2 個まで選べます、'); // 途中は、理由（problemOf）も、読み上げる
    expectStatus(/負担は/, 'unknown', 'わからない、');
    expectStatus(/大事な順/, 'declined', '答えたくない、');
    expectStatus(/要望/, 'unanswered', '未回答、');
  });

  it('Q の番号・題（Markdown の記号は外す）・必須の印が出る', () => {
    const survey = surveyOf({
      id: 'md',
      title: 't',
      sections: [
        {
          questions: [
            { id: 'a', type: 'text', title: '**大事**な [質問](https://example.com)', required: true },
            { id: 'b', type: 'text', title: '任意' },
          ],
        },
      ],
    });
    renderOutline(survey, emptySheet());
    const a = row(/大事な 質問/);
    expect(a.querySelector('.ol-no')).toHaveTextContent('Q1');
    expect(within(a).getByText('大事な 質問')).toBeInTheDocument();
    expect(within(a).getByText('必須')).toBeInTheDocument();
    expect(within(row(/任意/)).queryByText('必須')).toBeNull();
  });

  it('押すと、その質問の id で onJump が呼ばれる。はじめに・回答の確認も押せる', async () => {
    const { onJump, props } = renderOutline(surveyOf(SAMPLE), emptySheet());
    await userEvent.click(row(/要望/));
    expect(onJump).toHaveBeenCalledWith('wish');
    await userEvent.click(row(/はじめに/));
    await userEvent.click(row(/回答の確認/));
    expect(props.onIntro).toHaveBeenCalledOnce();
    expect(props.onReview).toHaveBeenCalledOnce();
  });

  it('条件で隠れた質問は載らない。表示されると載り、番号が付く', () => {
    const survey = surveyOf(SAMPLE);
    const hidden = renderOutline(survey, emptySheet());
    expect(screen.queryByRole('button', { name: /理由は/ })).toBeNull();
    expect(row(/大事な順/).querySelector('.ol-no')).toHaveTextContent('Q4');
    expect(hidden.props.groups.flatMap((g) => g.questions.map((q) => q.id))).not.toContain('why');
  });

  it('条件が満たされると載る', () => {
    renderOutline(surveyOf(SAMPLE), { ...emptySheet(), answers: { tool: { value: 'paper' } } });
    expect(row(/理由は/).querySelector('.ol-no')).toHaveTextContent('Q4');
  });

  it('説明（info）は載せない', () => {
    const survey = surveyOf({
      id: 'i',
      title: 't',
      sections: [
        {
          questions: [
            { id: 'note', type: 'info', title: 'お知らせ' },
            { id: 'a', type: 'text', title: '質問' },
          ],
        },
      ],
    });
    renderOutline(survey, emptySheet());
    expect(screen.queryByText('お知らせ')).toBeNull();
    expect(row(/質問/)).toBeInTheDocument();
  });

  it('現在の質問は、aria-current で強調する。導入・確認の画面では、その項目', () => {
    renderOutline(surveyOf(SAMPLE), emptySheet(), {
      current: surveyOf(SAMPLE).questions.find((q) => q.id === 'pain')?.id ?? null,
    });
    expect(row(/困りごと/)).toHaveAttribute('aria-current', 'true');
    expect(row(/何で管理/)).not.toHaveAttribute('aria-current');
  });

  it('導入の画面では「はじめに」が現在になる', () => {
    renderOutline(surveyOf(SAMPLE), emptySheet(), { screen: 'intro' });
    expect(row(/はじめに/)).toHaveAttribute('aria-current', 'true');
  });

  it('AI が足した節には、「AI からの追加」の印が付く', () => {
    const survey = surveyOf({
      ...SAMPLE,
      sections: [
        ...SAMPLE.sections,
        { title: '深掘り', round: 2, questions: [{ id: 'deep', type: 'text', title: 'もう少し' }] },
      ],
    });
    renderOutline(survey, emptySheet());
    const heading = screen.getByRole('heading', { name: /深掘り/ });
    expect(within(heading).getByText('AI からの追加')).toBeInTheDocument();
    expect(within(screen.getByRole('heading', { name: /現状/ })).queryByText('AI からの追加')).toBeNull();
  });

  it('あとから届いて、まだ開いていない質問には、「新着」の印（読み上げ用の文字つき）を付ける', () => {
    const survey = surveyOf(SAMPLE);
    renderOutline(survey, emptySheet(), { fresh: new Set(['wish']) });
    const item = row(/要望/);
    expect(within(item).getByText('新着')).toBeInTheDocument();
    expect(within(item).getByText('新着、未回答、')).toHaveClass('sr-only');
    expect(within(row(/大事な順/)).queryByText('新着')).toBeNull();
  });

  it('上部に、回答の数と、必須の未回答の数を出す', () => {
    renderOutline(surveyOf(SAMPLE), emptySheet(), {
      progress: { answered: 2, total: 5, requiredMissing: 1, partial: 0 },
    });
    expect(screen.getByText('回答 2 / 5 問')).toBeInTheDocument();
    expect(screen.getByText('必須の未回答 1 問')).toBeInTheDocument();
  });

  it('途中の質問があれば、その数を出す（進み具合の集計と同じ値）', () => {
    renderOutline(surveyOf(SAMPLE), emptySheet(), {
      progress: { answered: 1, total: 5, requiredMissing: 0, partial: 2 },
    });
    expect(screen.getByText('途中 2 問')).toBeInTheDocument();
  });

  it('必須がすべて済んでいれば、そう伝える', () => {
    renderOutline(surveyOf(SAMPLE), emptySheet(), {
      progress: { answered: 5, total: 5, requiredMissing: 0, partial: 0 },
    });
    expect(screen.getByText('必須はすべて回答済み')).toBeInTheDocument();
  });
});

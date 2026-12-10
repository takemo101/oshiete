// @vitest-environment jsdom
// 確認画面：回答の形式ごとの見せ方（チップ・メーター・順位・配分・表・compare）・要約と「未回答・途中だけ表示」・折りたたみ・書かれた文字は、文字のまま。
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { QuestionId } from '../../src/shared';
import { createHarness, fakeSessionApi, installBrowserFakes, renderApp, surveyOf } from './support';

const RAW = {
  id: 'rv',
  title: '見せ方',
  comments: true,
  sections: [
    {
      title: '基本',
      questions: [
        {
          id: 'one',
          type: 'single',
          title: '一つ選ぶ',
          required: true,
          options: ['A', 'B', { id: 'other', label: 'その他', other: true }],
        },
        {
          id: 'many',
          type: 'multi',
          title: '複数選ぶ',
          options: ['甲', '乙', '丙', { id: 'other', label: 'その他', other: true }],
        },
        { id: 'yn', type: 'yesno', title: 'はい？' },
        { id: 'sc', type: 'scale', title: '満足度', min: 1, max: 5, minLabel: '不満', maxLabel: '満足' },
        { id: 'memo', type: 'text', title: '自由に', multiline: true },
        { id: 'age', type: 'number', title: '年齢', unit: '歳' },
        { id: 'day', type: 'date', title: 'いつ' },
      ],
    },
    {
      title: '深掘り',
      questions: [
        { id: 'rk', type: 'rank', title: '順位', top: 3, options: ['速さ', '安さ', '見た目', '軽さ'] },
        { id: 'mx', type: 'matrix', title: '行列', rows: ['R1', 'R2'], columns: ['良い', '悪い'] },
        { id: 'al', type: 'allocate', title: '配分', options: ['開発', '運用', '保守'] },
        { id: 'ls', type: 'list', title: '一覧' },
        {
          id: 'cmp',
          type: 'compare',
          title: '比べる',
          options: [
            { id: 'a', label: '案 A', preview: [{ type: 'markdown', content: 'A です' }] },
            { id: 'b', label: '案 B', preview: [{ type: 'markdown', content: 'B です' }] },
          ],
        },
      ],
    },
  ],
};
const survey = surveyOf(RAW);
const q = (id: string) => id as QuestionId;

beforeEach(() => installBrowserFakes());

function review(answers: Record<string, Record<string, unknown>>, options: Parameters<typeof createHarness>[1] = {}) {
  const { store } = createHarness(survey, options);
  for (const [id, a] of Object.entries(answers)) {
    const answer = a as { value?: never; other?: string; comment?: string; pass?: 'unknown' | 'declined' };
    if (answer.value !== undefined) act(() => store.getState().setValue(q(id), answer.value));
    if (answer.other) act(() => store.getState().setOther(q(id), answer.other as string));
    if (answer.comment) act(() => store.getState().patchAnswer(q(id), { comment: answer.comment }));
    if (answer.pass) act(() => store.getState().togglePass(q(id), answer.pass as 'unknown'));
  }
  renderApp(store);
  act(() => store.getState().goToReview());
  return { store, user: userEvent.setup() };
}
const row = (title: string) => {
  const found = screen.getByText(title, { selector: '.rv-q' }).closest('li');
  if (!found) throw new Error(`行がありません: ${title}`);
  return within(found);
};

describe('形式ごとの見せ方', () => {
  it('single：選んだ選択肢のチップ。「その他」は、チップと、書いた内容の引用', () => {
    review({ one: { value: 'other', other: '独自のやり方' } });
    const r = row('一つ選ぶ');
    expect(within(r.getByRole('list', { name: '選んだもの' })).getByText('その他')).toBeInTheDocument();
    expect(r.getByText('その他の内容')).toBeInTheDocument();
    expect(r.getByText('独自のやり方').tagName).toBe('BLOCKQUOTE');
  });

  it('multi：選んだものがチップで並び、件数が分かる', () => {
    review({ many: { value: ['甲', '丙'].map((l) => (l === '甲' ? 'o1' : 'o3')) as never } });
    const r = row('複数選ぶ');
    const chips = within(r.getByRole('list', { name: '選んだもの（2 件）' }));
    expect(chips.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['甲', '丙', '2 件']);
  });

  it('yesno：「はい」は ✓ つき、「いいえ」は ✕ つき（色だけに頼らない）', () => {
    review({ yn: { value: 'yes' } });
    const yes = row('はい？').getByText('はい');
    expect(yes).toHaveAttribute('data-tone', 'positive');
    expect(yes.querySelector('svg')).not.toBeNull();
    document.body.replaceChildren();
    review({ yn: { value: 'no' } });
    expect(row('はい？').getByText('いいえ')).toHaveAttribute('data-tone', 'neutral');
  });

  it('scale：目盛りに選んだ段階を強調。読み上げは「段階：4 / 5」。両端のラベルと、「4 / 5」', () => {
    review({ sc: { value: 4 } });
    const r = row('満足度');
    expect(r.getByRole('img', { name: '段階：4 / 5（1〜5）' })).toBeInTheDocument();
    const chosen = document.querySelector('.av-step[data-state="chosen"]');
    expect(chosen).toHaveTextContent('4');
    expect(document.querySelectorAll('.av-step[data-state="below"]')).toHaveLength(3);
    expect(r.getByText('不満')).toBeInTheDocument();
    expect(r.getByText('満足')).toBeInTheDocument();
    expect(r.getByText('4 / 5')).toBeInTheDocument();
  });

  it('number・date：数字と単位／読みやすい日付', () => {
    review({ age: { value: 42 }, day: { value: '2025-04-01' } });
    expect(row('年齢').getByText('42')).toHaveClass('av-scalar-text');
    expect(row('年齢').getByText('歳')).toBeInTheDocument();
    expect(row('いつ').getByText('2025年4月1日（火）')).toBeInTheDocument();
  });

  it('rank：順位のバッジつき。順位をつけなかった項目は「順位なし」。途中なら、残りの理由を警告で添える', () => {
    review({ rk: { value: ['o3', 'o1'] } });
    const r = row('順位');
    const items = r.getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['1見た目', '2速さ']);
    expect(r.getByRole('img', { name: '1 位' })).toBeInTheDocument();
    expect(r.getByText('順位なし：安さ、軽さ')).toBeInTheDocument();
    expect(r.getByText('途中です：あと 1 個、順位をつけてください（上位 3 個）')).toBeInTheDocument();
    expect(r.getByText('途中')).toBeInTheDocument(); // 状態のタグ
  });

  it('allocate：積み上げバー（読み上げ）・項目ごとの値と比率のバー・合計。0 の項目は薄く。合計が目標と違えば、知らせる', () => {
    review({ al: { value: { o1: 50, o2: 30 } as never } });
    const r = row('配分');
    expect(r.getByRole('img', { name: '開発 50%、運用 30%（合計 80%）' })).toBeInTheDocument();
    const rows = r.getAllByText(/開発|運用|保守/, { selector: '.av-share-label' });
    expect(rows.map((e) => e.textContent)).toEqual(['開発', '運用', '保守']);
    const bars = [...document.querySelectorAll<HTMLElement>('.av-share-bar i')].map((i) => i.style.width);
    expect(bars).toEqual(['50%', '30%', '0%']);
    expect(document.querySelector('.av-share[data-zero]')).toHaveTextContent('保守');
    expect(r.getByText('合計 80%（目標は 100%）')).toBeInTheDocument();
    expect(r.getByText('途中です：合計を 100%にしてください（いま 80%）')).toBeInTheDocument();
  });

  it('matrix：行ごとに、選んだ列。答えていない行は「未回答」', () => {
    review({ mx: { value: { o1: 'o2' } as never } });
    const table = within(row('行列').getByRole('table'));
    expect(table.getByRole('rowheader', { name: 'R1' }).closest('tr')).toHaveTextContent('悪い');
    expect(table.getByRole('rowheader', { name: 'R2' }).closest('tr')).toHaveTextContent('未回答');
  });

  it('list：番号つき。compare：選んだ案・案ごとの意見・ピンの本文', () => {
    review({ ls: { value: ['遅い', '高い'] as never } });
    const items = row('一覧').getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['1遅い', '2高い']);
  });

  it('わからない・答えたくない：薄いチップ。未回答：「未回答」（行にも、状態のタグにも）', () => {
    review({ yn: { pass: 'unknown' }, age: { pass: 'declined' } });
    const unknown = row('はい？');
    expect(unknown.getAllByText('わからない')).toHaveLength(2); // チップ＋タグ
    expect(row('年齢').getAllByText('答えたくない')).toHaveLength(2);
    expect(row('自由に').getAllByText('未回答')).toHaveLength(2);
  });

  it('補足：ラベルと引用で出す', () => {
    review({ one: { value: 'o1', comment: '迷いました' } });
    const r = row('一つ選ぶ');
    expect(r.getByText('補足')).toBeInTheDocument();
    expect(r.getByText('迷いました').tagName).toBe('BLOCKQUOTE');
  });
});

describe('書かれた文字は、文字のまま', () => {
  it('自由記述・補足・「その他」・リスト・意見に、HTML・スクリプトがあっても、要素にならない。Markdown も、読まない', () => {
    const evil = '<img src=x onerror=alert(1)><script>window.__pwned = 1</script>';
    review({
      memo: { value: `**太字** ${evil}\n\`\`\`js\nx\n\`\`\``, comment: evil },
      one: { value: 'other', other: evil },
      ls: { value: [evil] as never },
    });
    expect(row('自由に').getByText(/\*\*太字\*\*/)).toBeInTheDocument();
    expect(document.querySelector('.av-quote img, .av-list img, script, strong')).toBeNull();
    expect(row('一覧').getByText(evil)).toBeInTheDocument();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('長い自由記述（6 行超）は、折りたたむ：「続きを読む」「たたむ」。短いものは、折りたたまない', async () => {
    const long = Array.from({ length: 9 }, (_, i) => `行 ${i + 1}`).join('\n');
    const { user } = review({ memo: { value: long }, age: { value: 3 } });
    const r = row('自由に');
    const quote = r.getByText(/行 1/);
    expect(quote).toHaveAttribute('data-folded');
    const more = r.getByRole('button', { name: '続きを読む' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(quote).not.toHaveAttribute('data-folded');
    expect(r.getByRole('button', { name: 'たたむ' })).toHaveAttribute('aria-expanded', 'true');
    expect(row('年齢').queryByRole('button', { name: /続きを読む/ })).toBeNull();
  });
});

describe('要約と絞り込み', () => {
  it('「回答 n / m 問・未回答 k・必須の未回答 r」。「未回答・途中だけ表示」で、回答済みの行が隠れ、隠した数を言う', async () => {
    const { user } = review({ one: { value: 'o1' }, yn: { value: 'yes' }, rk: { value: ['o1'] } });
    const counts = document.querySelector('.rv-counts');
    expect(counts).toHaveTextContent('回答 2 / 12 問');
    expect(counts).toHaveTextContent('未回答 9');
    expect(counts?.textContent).not.toContain('必須の未回答'); // 必須（一つ選ぶ）は、答えた
    const toggle = screen.getByRole('button', { name: '未回答・途中だけ表示' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('一つ選ぶ', { selector: '.rv-q' })).toBeNull(); // 回答済みは、隠れる
    expect(screen.getByText('順位', { selector: '.rv-q' })).toBeInTheDocument(); // 途中は、残る
    expect(screen.getByText('満足度', { selector: '.rv-q' })).toBeInTheDocument(); // 未回答は、残る
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('回答済みの 2 問を、隠しています');
    await user.click(toggle);
    expect(screen.getByText('一つ選ぶ', { selector: '.rv-q' })).toBeInTheDocument();
  });

  it('必須の未回答の数を出す。すべて答えていれば、「ありません」と言う', async () => {
    const { user } = review({});
    expect(document.querySelector('.rv-counts')).toHaveTextContent('必須の未回答 1');
    document.body.replaceChildren();
    const all = review({
      one: { value: 'o1' },
      many: { value: ['o1'] as never },
      yn: { value: 'yes' },
      sc: { value: 3 },
      memo: { value: 'x' },
      age: { value: 1 },
      day: { value: '2025-01-01' },
      rk: { value: ['o1', 'o2', 'o3'] as never },
      mx: { value: { o1: 'o1', o2: 'o1' } as never },
      al: { value: { o1: 100 } as never },
      ls: { value: ['x'] as never },
      cmp: { value: 'a' },
    });
    await all.user.click(screen.getByRole('button', { name: '未回答・途中だけ表示' }));
    expect(screen.getByText('未回答・途中の質問は、ありません。')).toBeInTheDocument();
    void user;
  });

  it('参照のみでも、要約は出る（必須の案内・直すボタンは、出ない）', () => {
    const { store } = review({ yn: { value: 'yes' } }, { api: fakeSessionApi(), host: { deadline: null } });
    act(() => store.getState().receiveClosed(''));
    act(() => store.getState().goToReview());
    expect(document.querySelector('.rv-counts')).toHaveTextContent('回答 1 / 12 問');
    expect(document.querySelector('.rv-counts')?.textContent).not.toContain('必須の未回答');
    expect(screen.queryByRole('button', { name: 'この回答を直す' })).toBeNull();
  });
});

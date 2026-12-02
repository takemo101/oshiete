// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuestionId } from '../../src/shared';
import { App } from '../../src/web/App';
import { ImportFileProvider } from '../../src/web/features/export/import-file';
import { clampSide, dragOutcome, sideMaxFor, steppedSide } from '../../src/web/features/outline/side-width';
import {
  createBrowserPreferenceStore,
  createMemoryPreferenceStore,
  type PreferenceStore,
} from '../../src/web/persistence/ui-preferences';
import { AppStoreProvider } from '../../src/web/store/context';
import { createHarness, installBrowserFakes, SAMPLE, surveyOf } from './support';

describe('左の一覧の幅の計算', () => {
  it('範囲は 200〜480px：199 は 200・481 は 480 に収める', () => {
    expect([199, 200, 260, 480, 481].map((w) => clampSide(w))).toEqual([200, 200, 260, 480, 480]);
  });

  it('窓が狭いときは、上限を抑えて、本文の最小幅（520px）を残す。下限は割らない', () => {
    expect(sideMaxFor(1600)).toBe(480);
    expect(sideMaxFor(1024)).toBe(480);
    expect(sideMaxFor(900)).toBe(380);
    expect(sideMaxFor(600)).toBe(200);
    expect(clampSide(480, sideMaxFor(900))).toBe(380);
  });

  it('ドラッグ：140px 未満で「離すと畳む」。140〜199px は、畳まずに下限（200px）で止まる', () => {
    expect(dragOutcome(139, 480)).toEqual({ width: 200, collapse: true });
    expect(dragOutcome(140, 480)).toEqual({ width: 200, collapse: false });
    expect(dragOutcome(199, 480)).toEqual({ width: 200, collapse: false });
    expect(dragOutcome(333.4, 480)).toEqual({ width: 333, collapse: false });
    expect(dragOutcome(900, 480)).toEqual({ width: 480, collapse: false });
  });

  it('矢印キーは 24px ずつ。下限・上限で止まる（畳まない）', () => {
    expect(steppedSide(260, 'ArrowRight', 480)).toBe(284);
    expect(steppedSide(260, 'ArrowLeft', 480)).toBe(236);
    expect(steppedSide(210, 'ArrowLeft', 480)).toBe(200);
    expect(steppedSide(470, 'ArrowRight', 480)).toBe(480);
  });
});

describe('画面の好み（oshiete:ui:v1）：幅・畳んだ節', () => {
  const storageOf = (initial?: string): Storage => {
    const data = new Map<string, string>(initial === undefined ? [] : [['oshiete:ui:v1', initial]]);
    return {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
    } as Storage;
  };

  it('幅・畳んだ節のない古い記録も、読める（既定）', () => {
    const prefs = createBrowserPreferenceStore(storageOf('{"outlineOpen":false,"dismissedMessages":{"a":"m1"}}'));
    expect(prefs.load()).toMatchObject({ outlineOpen: false, dismissedMessages: { a: 'm1' } });
    expect(prefs.load().outlineWidth).toBeUndefined();
    expect(prefs.load().collapsedSections).toBeUndefined();
  });

  it('範囲外・壊れた幅は、既定に戻す。ほかの設定は、残す', () => {
    for (const bad of ['9999', '"広い"', '10', 'null']) {
      const prefs = createBrowserPreferenceStore(storageOf(`{"outlineOpen":false,"outlineWidth":${bad}}`));
      expect(prefs.load().outlineWidth).toBeUndefined();
      expect(prefs.load().outlineOpen).toBe(false);
    }
    expect(createBrowserPreferenceStore(storageOf('{"outlineWidth":333}')).load().outlineWidth).toBe(333);
  });
});

/** 左の一覧と取っ手を含む画面（幅・畳んだ節を覚える preferences つき） */
function boot(preferences: PreferenceStore = createMemoryPreferenceStore(), raw: Record<string, unknown> = SAMPLE) {
  const harness = createHarness(surveyOf(raw), { preferences });
  const view = render(
    <AppStoreProvider store={harness.store}>
      <ImportFileProvider>
        <App preferences={preferences} />
      </ImportFileProvider>
    </AppStoreProvider>,
  );
  return { ...harness, ...view, preferences, user: userEvent.setup() };
}

const handle = () => screen.getByRole('separator');
const width = () => Number(handle().getAttribute('aria-valuenow'));
const down = (x: number) => fireEvent.pointerDown(handle(), { clientX: x, button: 0, pointerId: 1 });
const move = (x: number) => fireEvent.pointerMove(handle(), { clientX: x, pointerId: 1 });
const release = () => fireEvent.lostPointerCapture(handle(), { pointerId: 1 });
const nav = () => within(screen.getByRole('navigation', { name: '質問の一覧' }));

beforeEach(() => {
  installBrowserFakes();
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 });
});

describe('取っ手：幅の変更・畳み', () => {
  it('既定は 260px。ドラッグで幅が変わり、離すと覚える（開き直すと、同じ幅）', () => {
    const first = boot();
    expect(width()).toBe(260);
    expect(handle()).toHaveAttribute('aria-valuemin', '200');
    expect(handle()).toHaveAttribute('aria-valuemax', '480');
    down(260);
    move(320);
    expect(width()).toBe(320);
    expect(first.preferences.load().outlineWidth).toBeUndefined(); // ドラッグ中は、保存しない
    release();
    expect(first.preferences.load().outlineWidth).toBe(320);
    first.unmount();
    boot(first.preferences);
    expect(width()).toBe(320);
  });

  it('範囲を越えるドラッグは、200〜480px で止まる（140px 以上なら、畳まない）', () => {
    boot();
    down(260);
    move(170);
    expect(width()).toBe(200);
    expect(handle()).not.toHaveClass('willfold');
    move(900);
    expect(width()).toBe(480);
    release();
    expect(width()).toBe(480);
  });

  it('140px 未満になると、琥珀色になり「離すと畳まれます」と知らせる。戻せば、畳まず、そのときの幅', () => {
    boot();
    down(260);
    move(100);
    expect(handle()).toHaveClass('willfold');
    expect(handle()).toHaveAttribute('aria-valuetext', '200px。離すと畳まれます');
    move(350);
    expect(handle()).not.toHaveClass('willfold');
    expect(handle()).not.toHaveAttribute('aria-valuetext');
    release();
    expect(width()).toBe(350);
    expect(screen.getByRole('navigation', { name: '質問の一覧' })).toBeInTheDocument();
  });

  it('140px 未満で離すと畳んで細いレールになる。開き直すと、ドラッグを始める前の幅', async () => {
    const { store, preferences, user } = boot();
    fireEvent.keyDown(handle(), { key: 'ArrowRight' }); // 284px
    expect(width()).toBe(284);
    down(284);
    move(100);
    release();
    expect(store.getState().outlineOpen).toBe(false);
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.queryByRole('navigation', { name: '質問の一覧' })).toBeNull();
    expect(preferences.load().outlineWidth).toBe(284); // 狭めている途中の幅ではなく
    await user.click(screen.getByRole('button', { name: '一覧を開く' }));
    expect(store.getState().outlineOpen).toBe(true);
    expect(width()).toBe(284);
  });

  it('矢印キーは 24px ずつ。上限・下限で止まり、畳まない', () => {
    const { store } = boot();
    for (let i = 0; i < 20; i++) fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(width()).toBe(480);
    for (let i = 0; i < 20; i++) fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(width()).toBe(200);
    expect(store.getState().outlineOpen).toBe(true);
  });

  it('ダブルクリックで、既定の幅（260px）へ戻る', () => {
    const { preferences } = boot();
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    fireEvent.doubleClick(handle());
    expect(width()).toBe(260);
    expect(preferences.load().outlineWidth).toBe(260);
  });

  it('窓が狭いときは、覚えている幅を書き換えずに、上限で抑える（本文の最小幅を守る）', () => {
    const { preferences } = boot();
    for (let i = 0; i < 20; i++) fireEvent.keyDown(handle(), { key: 'ArrowRight' }); // 480px を覚える
    act(() => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 });
      window.dispatchEvent(new Event('resize'));
    });
    expect(width()).toBe(380);
    expect(handle()).toHaveAttribute('aria-valuemax', '380');
    expect(preferences.load().outlineWidth).toBe(480);
  });
});

describe('一覧の見やすさ：レール・節の畳み・途中の理由', () => {
  const toRail = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: '質問の一覧を畳む' }));

  it('「畳む」で細いレールになる：質問ごとの状態の記号だけが並び、押すと、その質問へ飛ぶ', async () => {
    const { store, user } = boot();
    await user.click(screen.getByRole('button', { name: 'はじめる' }));
    await user.click(screen.getByRole('radio', { name: /Excel/ }));
    await toRail(user);
    expect(store.getState().outlineOpen).toBe(false);
    expect(screen.queryByRole('separator')).toBeNull();
    const rail = within(screen.getByRole('complementary', { name: /細い表示/ }));
    const item = rail.getByRole('button', { name: /何で管理/ });
    expect(item).toHaveAccessibleName(/回答済み/);
    expect(item.querySelector('svg')).toHaveAttribute('data-status', 'answered');
    expect(item).toHaveAttribute('title', expect.stringContaining('何で管理していますか？'));
    expect(rail.getByRole('button', { name: /要望/ }).querySelector('svg')).toHaveAttribute(
      'data-status',
      'unanswered',
    );
    await user.click(rail.getByRole('button', { name: /要望/ }));
    expect(screen.getByRole('main')).toHaveTextContent('要望');
    expect(rail.getByRole('button', { name: /要望/ })).toHaveAttribute('aria-current', 'true');
  });

  it('畳んだあと、焦点が、レールの「一覧を開く」へ移る。開き直すと、「畳む」へ戻る', async () => {
    const { user } = boot();
    await toRail(user);
    expect(screen.getByRole('button', { name: '一覧を開く' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '一覧を開く' }));
    expect(screen.getByRole('button', { name: '質問の一覧を畳む' })).toHaveFocus();
  });

  it('節の見出しで、節を畳める。畳んでも、いま見ている質問の行は残る。畳みは覚える', async () => {
    const first = boot();
    await first.user.click(screen.getByRole('button', { name: 'はじめる' }));
    const heading = () => nav().getByRole('button', { name: /^現状/ });
    expect(heading()).toHaveAttribute('aria-expanded', 'true');
    await first.user.click(heading());
    expect(heading()).toHaveAttribute('aria-expanded', 'false');
    expect(nav().queryByRole('button', { name: /困りごと/ })).toBeNull();
    expect(nav().getByRole('button', { name: /何で管理/ })).toHaveAttribute('aria-current', 'true'); // いまの質問は、残す
    expect(nav().getByRole('button', { name: /大事な順/ })).toBeInTheDocument(); // 別の節は、そのまま
    first.unmount();
    boot(first.preferences);
    expect(nav().getByRole('button', { name: /^現状/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('節の見出しに、答えた数と、必須の未回答の数（赤い数）が出る', () => {
    boot();
    const heading = nav().getByRole('button', { name: /^現状/ });
    expect(heading).toHaveTextContent('0/3'); // tool・pain・load（why は条件で隠れている）
    expect(within(heading).getByText('1')).toHaveClass('ol-sec-req'); // 必須の tool が、まだ
    expect(heading).toHaveAccessibleName('現状、回答済み0/3、必須の未回答1問');
  });

  it('「途中」の質問は、理由を、行の title と読み上げ用の文字に出す。上部に、途中の数も出す', () => {
    const { store } = boot(createMemoryPreferenceStore(), {
      id: 'partial',
      title: 'テスト',
      sections: [{ title: '書く', questions: [{ id: 'memo', type: 'text', title: '理由', minLength: 5 }] }],
    });
    expect(screen.queryByText(/途中 \d+ 問/)).toBeNull();
    act(() => store.getState().setValue('memo' as QuestionId, 'ab'));
    const row = nav().getByRole('button', { name: /理由/ });
    expect(row).toHaveAttribute('title', '理由（5 字以上で書いてください）');
    expect(row).toHaveTextContent('途中。5 字以上で書いてください、');
    expect(screen.getByText('途中 1 問')).toBeInTheDocument();
  });
});

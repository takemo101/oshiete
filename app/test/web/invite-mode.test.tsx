// @vitest-environment jsdom
// 招待（記名）の画面：導入で「◯◯さんとして回答しています」・ヘッダーの名前・匿名の文言は出さない・名前は文字として出す・提出後も直して出し直せる。
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { QuestionId } from '../../src/shared';
import type { Respondent } from '../../src/web/features/session/api';
import { createHarness, fakeSessionApi, installBrowserFakes, renderApp, SAMPLE, surveyOf } from './support';

const survey = surveyOf(SAMPLE);
const NAME = '山田 太郎';

function boot(respondent: Respondent | undefined, api = fakeSessionApi()) {
  const harness = createHarness(survey, { api, host: { deadline: null, ...(respondent ? { respondent } : {}) } });
  renderApp(harness.store);
  return { ...harness, api, user: userEvent.setup() };
}
const header = () => within(screen.getByRole('banner'));
const main = () => within(screen.getByRole('main'));

beforeEach(() => installBrowserFakes());

describe('招待（記名）の導入とヘッダー', () => {
  it('導入：誰として答えているか・この URL は専用・記名で記録される、を言う。匿名とは言わない', () => {
    boot({ kind: 'invite', name: NAME });
    const intro = main().getByText(/さんとして回答しています/);
    expect(intro).toHaveTextContent(
      `${NAME}さんとして回答しています。この URL は、あなた専用です。ほかの人に教えないでください。回答は、お名前と結びついて記録されます。`,
    );
    expect(screen.queryByText(/匿名/)).toBeNull();
    expect(screen.queryByText(/お名前（任意）/)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull(); // 名前の入力欄（共同回答用）は出ない
  });

  it('ヘッダー：名前を小さく出す（匿名とは言わない）。参照のみになると、「参照のみ」', () => {
    const { store } = boot({ kind: 'invite', name: NAME });
    expect(header().getByText(NAME)).toBeInTheDocument();
    expect(header().getByText('さんとして回答中')).toBeInTheDocument();
    expect(header().queryByText('匿名で回答中')).toBeNull();
    act(() => store.getState().receiveClosed(''));
    expect(header().getByText('参照のみ')).toBeInTheDocument();
    expect(header().queryByText(NAME)).toBeNull();
  });

  it('匿名（配布のパスワード）：これまでどおり。記名の文言は出ない', () => {
    boot({ kind: 'anonymous' });
    expect(main().getByText(/回答は、匿名で、このアンケートのサーバーに保存されます/)).toBeInTheDocument();
    expect(header().getByText('匿名で回答中')).toBeInTheDocument();
    expect(screen.queryByText(/さんとして回答/)).toBeNull();
    expect(screen.queryByText(/あなた専用/)).toBeNull();
  });

  it('respondent がなければ、匿名', () => {
    boot(undefined);
    expect(header().getByText('匿名で回答中')).toBeInTheDocument();
  });

  it('名前に HTML・スクリプトの文字があっても、文字として出る（要素にならない）', () => {
    const evil = '<img src=x onerror=alert(1)><script>window.__pwned = 1</script>';
    boot({ kind: 'invite', name: evil });
    expect(main().getByText(evil)).toBeInTheDocument();
    expect(header().getByText(evil)).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });
});

describe('招待：提出後も、期限までは、直して出し直せる（配布と同じ規則）', () => {
  it('完了 → 回答を直す → 直して、もう一度提出できる。参照のみになるまで', async () => {
    const { store, api, user } = boot({ kind: 'invite', name: NAME });
    act(() => store.getState().setValue('tool' as QuestionId, 'excel'));
    await act(() => store.getState().submitAnswers());
    expect(main().getByRole('heading', { name: 'ご回答ありがとうございました' })).toBeInTheDocument();
    await user.click(main().getByRole('button', { name: '回答を直す' }));
    act(() => store.getState().setValue('tool' as QuestionId, 'paper'));
    await act(() => store.getState().submitAnswers());
    expect(api.submit).toHaveBeenCalledTimes(2);
    expect(api.submit).toHaveBeenLastCalledWith(
      expect.objectContaining({ finished: true, answers: expect.objectContaining({ tool: { value: 'paper' } }) }),
    );
    act(() => store.getState().receiveClosed(''));
    expect(main().queryByRole('button', { name: '回答を直す' })).toBeNull();
  });
});

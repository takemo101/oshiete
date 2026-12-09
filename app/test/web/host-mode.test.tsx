// @vitest-environment jsdom
// ホスト型（配布）の画面：AI の部品を出さない・「完了」で提出して、直して、出し直せる・参照のみ（管理者が止めた・締め切り）は、見るだけ。
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, type QuestionId } from '../../src/shared';
import type { ServerHostMeta, ServerMeta, ServerSnapshot, SessionApi } from '../../src/web/features/session/api';
import { startLiveSync } from '../../src/web/features/session/live-sync';
import { deadlineLabel, editable } from '../../src/web/store/derive';
import { createHarness, fakeSessionApi, installBrowserFakes, renderApp, SAMPLE, surveyOf } from './support';

const id = (s: string) => s as QuestionId;
const survey = surveyOf(SAMPLE);

const hostPart = (over: Partial<ServerHostMeta> = {}): ServerHostMeta => ({
  deadline: null,
  submitted: false,
  submittedAt: null,
  expired: false,
  ...over,
});
const meta = (over: Partial<ServerMeta> = {}, host: Partial<ServerHostMeta> = {}): ServerMeta => ({
  closed: false,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: hostPart(host),
  ...over,
});
const snapshot = (m: ServerMeta, over: Partial<ServerSnapshot> = {}): ServerSnapshot => ({
  survey,
  hash: asSurveyHash('h1'),
  sheet: { answers: {}, respondent: '', startedAt: null, updatedAt: null, finished: false },
  meta: m,
  ...over,
});
const failure = (status: number) => ({ ok: false as const, errors: [{ kind: 'http' as const, status }] });

function hostHarness(api: SessionApi, deadline: string | null = null, now?: () => Date) {
  return createHarness(survey, { api, host: { deadline }, ...(now ? { now } : {}) });
}
/** 必須（受注の管理）に答えた、ホスト型のストア */
function answeredStore(api: SessionApi, deadline: string | null = null) {
  const harness = hostHarness(api, deadline);
  harness.store.getState().setValue(id('tool'), 'excel');
  return harness.store;
}

describe('ホスト型のストア', () => {
  it('「完了」の提出：必須が残っていれば送らない。答えると、提出して、完了画面になる（締め切りまでは、出し直せる）', async () => {
    const api = fakeSessionApi();
    const { store } = hostHarness(api);
    await store.getState().submitAnswers();
    expect(api.submit).not.toHaveBeenCalled();

    store.getState().setValue(id('tool'), 'excel');
    await store.getState().submitAnswers();
    expect(api.submit).toHaveBeenCalledWith(
      expect.objectContaining({ finished: true, answers: { tool: { value: 'excel' } } }),
    );
    expect(store.getState().screen).toBe('done');
    expect(store.getState().sheet.finished).toBe(true);
    expect(store.getState().link?.host?.submitted).toBe(true);
    expect(editable(store.getState())).toBe(true);

    store.getState().reopen();
    expect(store.getState().screen).toBe('review');
    expect(store.getState().sheet.finished).toBe(false);
    await store.getState().submitAnswers();
    expect(api.submit).toHaveBeenCalledTimes(2);
  });

  it('「AI に送る」の経路は、使わない（未送信の質問があっても、AI 向けの提出はしない）', async () => {
    const api = fakeSessionApi();
    const { store } = hostHarness(api);
    store.getState().setValue(id('pain'), ['a']);
    await store.getState().submit();
    expect(api.submit).not.toHaveBeenCalled();
    expect(store.getState().screen).not.toBe('wait');
  });

  it('提出が 409（閉じた）：状態を取り直して、管理者の一言つきの読み取り専用になる。回答は、完了にしない', async () => {
    const api = fakeSessionApi({
      submit: vi.fn(async () => failure(409)),
      fetchState: vi.fn(async () => ({
        ok: true as const,
        value: snapshot(meta({ closed: true, closeMessage: '終わりました' })),
      })),
    });
    const store = answeredStore(api);
    await store.getState().submitAnswers();
    expect(store.getState().screen).toBe('done');
    expect(store.getState().link).toMatchObject({ closed: true, closeMessage: '終わりました', submitting: false });
    expect(store.getState().sheet.finished).toBe(false);
    expect(editable(store.getState())).toBe(false);
  });

  it('提出できなかった（つながらない）：回答は残り、理由を出す。画面は移らない', async () => {
    const api = fakeSessionApi({
      submit: vi.fn(async () => ({ ok: false as const, errors: [{ kind: 'network' as const }] })),
    });
    const store = answeredStore(api);
    store.getState().goToReview();
    await store.getState().submitAnswers();
    expect(store.getState().screen).toBe('review');
    expect(store.getState().link).toMatchObject({ reachable: false, submitting: false });
    expect(store.getState().link?.submitError).toContain('送れませんでした');
    expect(store.getState().sheet).toMatchObject({ finished: false, answers: { tool: { value: 'excel' } } });
  });

  it('起動：提出済みの回答（サーバー）は、「完了」のまま取り込む。AI モードの規則（待っていなければ、途中に戻す）は、使わない', () => {
    const { store } = hostHarness(fakeSessionApi());
    store.getState().adoptServerSnapshot(
      snapshot(meta({}, { submitted: true }), {
        sheet: {
          answers: { tool: { value: 'paper' } },
          respondent: '',
          startedAt: '2026-01-01T00:00:00.000Z',
          updatedAt: null,
          finished: true,
        },
      }),
    );
    expect(store.getState().sheet.finished).toBe(true);
    expect(store.getState().link?.host?.submitted).toBe(true);
    expect(store.getState().screen).toBe('intro'); // 続きから（完了画面）
    store.getState().start();
    expect(store.getState().screen).toBe('done');
  });

  it('起動：参照のみ（管理者が止めた）・締め切りを過ぎた（この端末の時刻）・期限切れの印は、完了画面で、見るだけ', () => {
    const stopped = hostHarness(fakeSessionApi()).store;
    stopped.getState().adoptServerSnapshot(snapshot(meta({ closed: true, closeMessage: '止めました' })));
    expect(stopped.getState()).toMatchObject({ screen: 'done', link: { closed: true, closeMessage: '止めました' } });
    expect(stopped.getState().link?.host?.expired).toBe(false);

    const now = () => new Date('2026-12-21T00:00:00.000Z');
    const late = hostHarness(fakeSessionApi(), '2026-12-20T08:00:00.000Z', now).store;
    late.getState().adoptServerSnapshot(snapshot(meta({}, { deadline: '2026-12-20T08:00:00.000Z' })));
    expect(late.getState()).toMatchObject({ screen: 'done', link: { closed: true, host: { expired: true } } });

    const flagged = hostHarness(fakeSessionApi()).store;
    flagged.getState().adoptServerSnapshot(snapshot(meta({ closed: true }, { expired: true })));
    expect(flagged.getState().link).toMatchObject({ closed: true, host: { expired: true } });

    // 締め切り前なら、答えられる
    const early = hostHarness(fakeSessionApi(), '2099-01-01T00:00:00.000Z', now).store;
    early.getState().adoptServerSnapshot(snapshot(meta({}, { deadline: '2099-01-01T00:00:00.000Z' })));
    expect(early.getState()).toMatchObject({ screen: 'intro', link: { closed: false } });
  });

  it('管理者の一言があれば、期限切れとは扱わない。一言がなく締め切りを過ぎていれば、期限切れ', () => {
    const now = () => new Date('2026-12-21T00:00:00.000Z');
    const deadline = '2026-12-20T08:00:00.000Z';
    const withMessage = hostHarness(fakeSessionApi(), deadline, now).store;
    withMessage.getState().receiveClosed('受け付けは終わりました');
    expect(withMessage.getState().link?.host?.expired).toBe(false);
    const bare = hostHarness(fakeSessionApi(), deadline, now).store;
    bare.getState().receiveClosed('');
    expect(bare.getState().link?.host?.expired).toBe(true);
  });

  it('締め切りの表示：「12/20 17:00 まで」（この端末の時刻）。ホスト型でも、締め切りがなければ、出さない', () => {
    const at = new Date(2099, 11, 20, 17, 0).toISOString();
    expect(deadlineLabel(hostHarness(fakeSessionApi(), at).store.getState())).toBe('12/20 17:00 まで');
    expect(deadlineLabel(hostHarness(fakeSessionApi(), null).store.getState())).toBeNull();
    expect(deadlineLabel(hostHarness(fakeSessionApi(), 'あした').store.getState())).toBeNull();
    expect(deadlineLabel(createHarness(survey).store.getState())).toBeNull();
  });
});

describe('ホスト型の同期（live-sync）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const liveApi = (first: ServerSnapshot, overrides: Partial<SessionApi> = {}) =>
    fakeSessionApi({ fetchState: vi.fn(async () => ({ ok: true as const, value: first })), ...overrides });

  it('自動保存が 409（締め切り・公開停止）：状態を取り直して、読み取り専用にする。5 秒後に、送り直さない', async () => {
    const api = liveApi(snapshot(meta()), { putState: vi.fn(async () => failure(409)) });
    const { store } = hostHarness(api);
    const stop = await startLiveSync(store, api);
    expect(store.getState().screen).toBe('intro');
    vi.mocked(api.fetchState).mockResolvedValue({
      ok: true,
      value: snapshot(meta({ closed: true, closeMessage: '終了です' })),
    });
    store.getState().setValue(id('tool'), 'excel');
    await vi.advanceTimersByTimeAsync(600);
    expect(store.getState().link).toMatchObject({ closed: true, closeMessage: '終了です', reachable: true });
    expect(store.getState().screen).toBe('done');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.putState).toHaveBeenCalledOnce();
    stop();
  });

  it('開いたまま締め切りを過ぎると、その時刻に、読み取り専用になる（期限切れ）', async () => {
    const deadline = new Date(Date.now() + 10_000).toISOString();
    const api = liveApi(snapshot(meta({}, { deadline })));
    const { store } = hostHarness(api, deadline);
    const stop = await startLiveSync(store, api);
    expect(store.getState().link?.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(store.getState().link?.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(store.getState()).toMatchObject({ screen: 'done', link: { closed: true, host: { expired: true } } });
    stop();
  });
});

describe('ホスト型の画面', () => {
  beforeEach(() => installBrowserFakes());
  const main = () => within(screen.getByRole('main'));
  const footer = () => {
    const el = document.querySelector('footer');
    if (!el) throw new Error('フッタがありません');
    return within(el);
  };
  const boot = (deadline: string | null = null, api: SessionApi = fakeSessionApi()) => {
    const harness = hostHarness(api, deadline);
    renderApp(harness.store);
    return { ...harness, api, user: userEvent.setup() };
  };

  it('ヘッダ：「匿名で回答中」と締め切り。AI の部品（AI に送る・ベル・メニューの項目）は、出ない', async () => {
    const { user } = boot(new Date(2099, 11, 20, 17, 0).toISOString());
    const header = within(screen.getByRole('banner'));
    expect(header.getByText('匿名で回答中')).toBeInTheDocument();
    expect(header.getByText('12/20 17:00 まで')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /AI に送る/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /AI からのメッセージ/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    expect(screen.queryByRole('menuitem', { name: 'AI からのメッセージ' })).toBeNull();
    expect(screen.getByText(/匿名で、このアンケートのサーバーに保存されます/)).toBeInTheDocument();
  });

  it('確認画面の「完了」で提出する（必須が残っていれば、押せない）。完了画面から「回答を直す」で戻れる。名前は聞かない', async () => {
    const { user, store, api } = boot();
    act(() => store.getState().goToReview());
    expect(footer().getByRole('button', { name: '完了' })).toBeDisabled();
    act(() => store.getState().setValue(id('tool'), 'excel'));
    await user.click(footer().getByRole('button', { name: '完了' }));
    expect(api.submit).toHaveBeenCalledOnce();
    expect(await main().findByRole('heading', { name: 'ご回答ありがとうございました' })).toBeInTheDocument();
    expect(main().getByText(/回答を提出しました/)).toBeInTheDocument();
    expect(main().queryByText('返し方')).toBeNull();
    expect(main().queryByLabelText('お名前（任意）')).toBeNull();
    expect(main().getByRole('button', { name: '回答ファイル（.md）' })).toBeInTheDocument(); // 自分の回答の書き出し
    await user.click(main().getByRole('button', { name: '回答を直す' }));
    expect(main().getByRole('heading', { name: '回答の確認' })).toBeInTheDocument();
    expect(footer().getByRole('button', { name: '完了' })).toBeEnabled();
  });

  it('参照のみ：「参照のみ」の表示・管理者の一言・自分の回答の確認（直す・完了は出ない）・書き出し', async () => {
    const { user, store } = boot();
    act(() => store.getState().setValue(id('tool'), 'excel'));
    act(() => store.getState().receiveClosed('受け付けは終わりました'));
    expect(within(screen.getByRole('banner')).getByText('参照のみ')).toBeInTheDocument();
    expect(main().getByRole('heading', { name: '回答の受け付けは、終了しました' })).toBeInTheDocument();
    expect(main().getByText('受け付けは終わりました')).toBeInTheDocument();
    expect(main().queryByRole('button', { name: '回答を直す' })).toBeNull();
    expect(main().getByRole('button', { name: '回答ファイル（.md）' })).toBeInTheDocument();
    await user.click(main().getByRole('button', { name: 'あなたの回答を見る' }));
    expect(main().getByText(/参照のみです/)).toBeInTheDocument();
    expect(main().queryByRole('button', { name: 'この回答を直す' })).toBeNull();
    expect(screen.queryByRole('button', { name: '完了' })).toBeNull();
  });

  it('期限切れ：「期限が過ぎました」を出す', () => {
    const { store } = boot('2020-01-01T00:00:00.000Z');
    act(() => store.getState().receiveClosed(''));
    expect(main().getByText(/期限が過ぎました/)).toBeInTheDocument();
  });

  it('提出後の完了画面でも、メニューに「ファイルから読み込む」が出る（直せる間は、読み込める）。参照のみでは、出ない', async () => {
    const { user, store } = boot();
    act(() => store.getState().setValue(id('tool'), 'excel'));
    await act(() => store.getState().submitAnswers());
    expect(store.getState().screen).toBe('done');
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    expect(screen.getByRole('menuitem', { name: 'ファイルから読み込む' })).toBeInTheDocument();
    act(() => store.getState().receiveClosed('終わりました'));
    expect(screen.queryByRole('menuitem', { name: 'ファイルから読み込む', hidden: true })).toBeNull();
  });
});

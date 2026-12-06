// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, type QuestionId } from '../../src/shared';
import type { LiveEvents, ServerSnapshot } from '../../src/web/features/session/api';
import { startLiveSync } from '../../src/web/features/session/live-sync';
import { createHarness, fakeSessionApi, SAMPLE, surveyOf } from './support';

const id = (s: string) => s as QuestionId;
const survey = surveyOf(SAMPLE);
const snapshot = (over: Partial<ServerSnapshot> = {}): ServerSnapshot => ({
  survey,
  hash: asSurveyHash('h1'),
  sheet: { answers: {}, respondent: '', startedAt: null, updatedAt: null, finished: false },
  meta: {
    closed: false,
    closeMessage: '',
    round: 1,
    waiting: false,
    pendingMore: null,
    notice: null,
    messages: [],
    host: null,
  },
  ...over,
});

/** 通信の偽物：つないだときの出来事の受け口（events）を、テストが、直接、呼ぶ */
function liveApi(first = snapshot()) {
  let events: LiveEvents | undefined;
  const api = fakeSessionApi({
    fetchState: vi.fn(async () => ({ ok: true as const, value: first })),
    connect: vi.fn((e: LiveEvents) => {
      events = e;
      return { close() {} };
    }),
  });
  return { api, events: () => events as LiveEvents };
}

describe('AI モードの同期（live-sync）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('起動：サーバーの状態を取り込んでから、SSE につなぐ。回答が変わると、500ms 後に 1 回だけ PUT する', async () => {
    const { api } = liveApi();
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    expect(api.fetchState).toHaveBeenCalledOnce();
    expect(api.connect).toHaveBeenCalledOnce();
    store.getState().setValue(id('tool'), 'excel');
    store.getState().setValue(id('tool'), 'paper');
    await vi.advanceTimersByTimeAsync(499);
    expect(api.putState).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(api.putState).toHaveBeenCalledOnce();
    expect(api.putState).toHaveBeenCalledWith(
      expect.objectContaining({ answers: { tool: { value: 'paper' } } }),
      false,
    );
    expect(store.getState().savedAt).not.toBeNull();
    stop();
  });

  it('送れなければ（Fault）、つながっていないと知らせ、5 秒後にもう一度送る', async () => {
    const { api } = liveApi();
    api.putState = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, errors: [{ kind: 'network' }] })
      .mockResolvedValue({ ok: true, value: true });
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    store.getState().setValue(id('tool'), 'excel');
    await vi.advanceTimersByTimeAsync(600);
    expect(store.getState().link?.reachable).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.putState).toHaveBeenCalledTimes(2);
    expect(store.getState().link?.reachable).toBe(true);
    stop();
  });

  it('サーバーの状態を取れなければ、警告のために、つながっていないことにする（回答は、画面に残る）', async () => {
    const { api } = liveApi();
    api.fetchState = vi.fn(async () => ({ ok: false as const, errors: [{ kind: 'network' as const }] }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = createHarness(survey, { api });
    store.getState().setValue(id('tool'), 'excel');
    const stop = await startLiveSync(store, api);
    expect(store.getState().link?.reachable).toBe(false);
    expect(store.getState().sheet.answers.tool?.value).toBe('excel');
    stop();
  });

  it('サーバーが空で、画面に回答があるときは、起動後に、画面の回答をサーバーへ送る', async () => {
    const { api } = liveApi();
    const { store } = createHarness(survey, { api });
    store.getState().setValue(id('tool'), 'excel');
    await vi.advanceTimersByTimeAsync(0);
    (api.putState as ReturnType<typeof vi.fn>).mockClear();
    const stop = await startLiveSync(store, api);
    await vi.advanceTimersByTimeAsync(600);
    expect(api.putState).toHaveBeenCalledOnce();
    stop();
  });

  it('AI が終えたあとは、サーバーへ送らない（サーバーは受け取らず、「つながっていません」の警告になるため）', async () => {
    const { api, events } = liveApi();
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    store.getState().setValue(id('tool'), 'excel');
    events().onClosed('終わりました');
    await vi.advanceTimersByTimeAsync(600);
    window.dispatchEvent(new Event('pagehide'));
    expect(api.putState).not.toHaveBeenCalled();
    expect(store.getState().link?.reachable).toBe(true);
    stop();
  });

  it('ページを閉じるとき（pagehide）：まだ送っていない変更は、keepalive で送る。書き出しで「変えた」の印が消えていても、送る', async () => {
    const { api } = liveApi();
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    store.getState().setValue(id('tool'), 'excel');
    store.getState().markExported();
    window.dispatchEvent(new Event('pagehide'));
    expect(api.putState).toHaveBeenCalledOnce();
    expect(api.putState).toHaveBeenCalledWith(expect.objectContaining({ answers: { tool: { value: 'excel' } } }), true);
    stop();
  });

  it('ページを閉じるとき：すでに送ったものは、もう一度送らない', async () => {
    const { api } = liveApi();
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    store.getState().setValue(id('tool'), 'excel');
    await vi.advanceTimersByTimeAsync(600);
    expect(api.putState).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('pagehide'));
    expect(api.putState).toHaveBeenCalledOnce();
    stop();
  });

  it('SSE：survey・closed・再接続を、ストアに伝える。つながり直したら、取りこぼしを取り込む', async () => {
    const { api, events } = liveApi();
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);

    events().onTrouble();
    expect(store.getState().link?.reconnecting).toBe(true);
    // 切れている間に、AI が終えていた
    (api.fetchState as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      value: snapshot({
        meta: {
          closed: true,
          closeMessage: '終わりました',
          round: 1,
          waiting: false,
          pendingMore: null,
          notice: null,
          messages: [],
          host: null,
        },
      }),
    });
    events().onOpen();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().link?.reconnecting).toBe(false);
    expect(store.getState().screen).toBe('done');
    stop();
  });

  it('最初につながらなくても、あとで SSE がつながれば、取りこぼしを取り込み、つながっているとみなす', async () => {
    const { api, events } = liveApi();
    api.fetchState = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, errors: [{ kind: 'network' }] })
      .mockResolvedValue({ ok: true, value: snapshot() });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    expect(store.getState().link?.reachable).toBe(false);
    events().onOpen();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().link?.reachable).toBe(true);
    stop();
  });

  it('SSE の survey が読めなければ、知らせるだけで、画面は変えない', async () => {
    const { api, events } = liveApi();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    events().onUnreadable('壊れた定義');
    expect(store.getState().toast?.message).toContain('読み込めませんでした');
    expect(store.getState().screen).toBe('intro');
    stop();
  });

  it('止めると、SSE を閉じ、以後の回答を送らない', async () => {
    const close = vi.fn();
    const { api } = liveApi();
    api.connect = vi.fn(() => ({ close }));
    const { store } = createHarness(survey, { api });
    const stop = await startLiveSync(store, api);
    stop();
    expect(close).toHaveBeenCalledOnce();
    store.getState().setValue(id('tool'), 'excel');
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.putState).not.toHaveBeenCalled();
  });
});

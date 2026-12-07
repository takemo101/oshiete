// @vitest-environment jsdom
// 画面の通信が、サーバーの応答の形（shared/session の zod スキーマ）を、取りこぼさないこと。
// 画面側の `.catch()` は、形の食い違いを、黙って、既定値に変える。ここで、食い違いを、検出する。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type RespondentState, StateResponseSchema, SurveyEventSchema } from '../../src/shared';
import { createHttpSessionApi } from '../../src/web/features/session/api';
import { SAMPLE } from './support';

const serverMeta = {
  closed: false,
  closeMessage: '',
  round: 2,
  waiting: false,
  pendingRound: null,
  pendingMore: { question: 'q1', count: 2 },
  notice: '作れませんでした',
  // サーバーの id は、数（1 から増える）
  messages: [{ id: 3, round: 1, at: '2026-12-02T00:00:00.000Z', body: 'メッセージ' }],
};
const body = {
  survey: SAMPLE,
  hash: 'abc',
  state: { answers: {}, respondent: '', startedAt: null, updatedAt: null, finished: false },
  meta: serverMeta,
};

afterEach(() => vi.unstubAllGlobals());

describe('サーバーの応答の形', () => {
  it('テストの応答は、サーバーのスキーマに合っている（前提の確認）', () => {
    expect(StateResponseSchema.safeParse(body).success).toBe(true);
    expect(SurveyEventSchema.safeParse({ survey: SAMPLE, hash: 'abc', meta: serverMeta }).success).toBe(true);
  });

  it('GET state の meta（メッセージ・別の案の待ち・notice）が、そのまま、画面に届く', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
    );
    const got = await createHttpSessionApi({ mode: 'ai', session: 's', api: '/api/s/s' }).fetchState();
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.value.meta.messages).toEqual([
      { id: '3', round: 1, at: '2026-12-02T00:00:00.000Z', body: 'メッセージ' },
    ]);
    expect(got.value.meta.pendingMore).toEqual({ question: 'q1', count: 2 });
    expect(got.value.meta.notice).toBe('作れませんでした');
    expect(got.value.meta.round).toBe(2);
  });
  it('壊れた meta は、項目ごとに既定の値へ戻す。壊れた state は、空の回答にする', async () => {
    const broken = {
      survey: SAMPLE,
      state: { answers: 'x', respondent: 3, startedAt: 1, finished: 'yes' },
      meta: {
        closed: 'yes',
        closeMessage: 1,
        round: 'a',
        waiting: 1,
        pendingMore: { question: 'Q 1 ?', count: 2 }, // 質問 id として読めない
        notice: 5,
        messages: [{ id: 1, body: 'ok' }, { id: 2 }], // 2 件目は body が無い → 一覧ごと捨てる
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(broken), { status: 200 })),
    );
    const got = await createHttpSessionApi({ mode: 'ai', session: 's', api: '/api/s/s' }).fetchState();
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.value.meta).toMatchObject({
      closed: false,
      closeMessage: '',
      round: 1,
      waiting: false,
      pendingMore: null,
      notice: null,
      messages: [],
    });
    expect(got.value.sheet).toEqual({ answers: {}, respondent: '', startedAt: null, updatedAt: null, finished: false });
  });
});

describe('ホスト型のサーバーの応答の形', () => {
  // 型は、サーバー（shared/host）のもの：形が変わると、ここが型エラーになる
  const respondent: RespondentState = {
    survey: SAMPLE,
    hash: 'abc',
    state: {
      answers: { tool: { value: 'excel' } },
      respondent: '',
      startedAt: '2026-12-06T00:00:00.000Z',
      updatedAt: null,
      finished: true,
    },
    meta: {
      closed: true,
      closeMessage: '受け付けは終わりました',
      expired: false,
      mode: 'host',
      share: 'distribute',
      deadline: '2026-12-20T08:00:00.000Z',
      submitted: true,
      submittedAt: '2026-12-07T00:00:00.000Z',
    },
  };
  const host = {
    mode: 'host',
    session: 's',
    api: '/api/s/s',
    share: 'distribute',
    deadline: null,
    respondent: { kind: 'anonymous' },
  } as const;

  it('GET state の meta（参照のみ・管理者の一言・締め切り・提出済み）が、そのまま、画面に届く。AI の往復の項目は、既定の値', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(respondent), { status: 200 })),
    );
    const got = await createHttpSessionApi(host).fetchState();
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.value.meta).toMatchObject({
      closed: true,
      closeMessage: '受け付けは終わりました',
      waiting: false,
      messages: [],
      host: {
        deadline: '2026-12-20T08:00:00.000Z',
        submitted: true,
        submittedAt: '2026-12-07T00:00:00.000Z',
        expired: false,
      },
    });
    expect(got.value.sheet).toMatchObject({ answers: { tool: { value: 'excel' } }, finished: true });
  });

  it('まだ何も保存していない回答者（state が null）は、空の回答。AI モードの応答は、host を持たない', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ...respondent, state: null }), { status: 200 })),
    );
    const empty = await createHttpSessionApi(host).fetchState();
    expect(empty.ok && empty.value.sheet).toEqual({
      answers: {},
      respondent: '',
      startedAt: null,
      updatedAt: null,
      finished: false,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
    );
    const ai = await createHttpSessionApi({ mode: 'ai', session: 's', api: '/api/s/s' }).fetchState();
    expect(ai.ok && ai.value.meta.host).toBeNull();
  });

  it('書き込み（PUT state・POST submit）に、`X-Requested-With: oshiete` を付ける（サーバーが、CSRF 対策で求める）。AI モードは、付けない', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const sheet = { answers: {}, respondent: '', startedAt: null, finished: false };
    const api = createHttpSessionApi(host);
    await api.putState(sheet, true);
    await api.submit(sheet);
    const headers = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('x-requested-with'));
    expect(headers).toEqual(['oshiete', 'oshiete']);
    expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual([
      'PUT /api/s/s/state',
      'POST /api/s/s/submit',
    ]);

    fetchMock.mockClear();
    await createHttpSessionApi({ mode: 'ai', session: 's', api: '/api/s/s' }).putState(sheet);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('x-requested-with')).toBeNull();
  });

  it('ホスト型は、SSE（EventSource）につながない（サーバーに、その経路がない）', () => {
    const eventSource = vi.fn();
    vi.stubGlobal('EventSource', eventSource);
    const connection = createHttpSessionApi(host).connect({
      onOpen() {},
      onTrouble() {},
      onSurvey() {},
      onUnreadable() {},
      onClosed() {},
    });
    connection.close();
    expect(eventSource).not.toHaveBeenCalled();
  });
});

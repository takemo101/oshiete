// @vitest-environment jsdom
// 画面の通信が、サーバーの応答の形（shared/session の zod スキーマ）を、取りこぼさないこと。
// 画面側の `.catch()` は、形の食い違いを、黙って、既定値に変える。ここで、食い違いを、検出する。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StateResponseSchema, SurveyEventSchema } from '../../src/shared';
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
    const got = await createHttpSessionApi({ session: 's', api: '/api/s/s' }).fetchState();
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.value.meta.messages).toEqual([
      { id: '3', round: 1, at: '2026-12-02T00:00:00.000Z', body: 'メッセージ' },
    ]);
    expect(got.value.meta.pendingMore).toEqual({ question: 'q1', count: 2 });
    expect(got.value.meta.notice).toBe('作れませんでした');
    expect(got.value.meta.round).toBe(2);
  });
});

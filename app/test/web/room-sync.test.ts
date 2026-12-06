// @vitest-environment jsdom
// 共同回答の同期：0.4 秒のまとめ送り・順番・切断中の送り直し・提出と終了・触っている質問の知らせ。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, type QuestionId } from '../../src/shared';
import type { ServerMeta } from '../../src/web/features/session/api';
import type { OpsRequest, RoomApi, RoomEvents, RoomSnapshot } from '../../src/web/features/session/room-api';
import { startRoomSync } from '../../src/web/features/session/room-sync';
import { createMemoryNameStore } from '../../src/web/persistence/participant-name';
import { createHarness, SAMPLE, surveyOf } from './support';

const survey = surveyOf(SAMPLE);
const id = (s: string) => s as QuestionId;

const meta = (over: Partial<ServerMeta> = {}): ServerMeta => ({
  closed: false,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: { deadline: null, submitted: false, submittedAt: null, expired: false },
  ...over,
});
const room: RoomSnapshot = {
  rev: 0,
  items: [],
  participants: [],
  startedAt: null,
  updatedAt: null,
  submittedAt: null,
  submittedBy: null,
  you: 'me000000',
};
const network = { ok: false as const, errors: [{ kind: 'network' as const }] };
const http = (status: number) => ({ ok: false as const, errors: [{ kind: 'http' as const, status }] });

interface Fake {
  readonly api: RoomApi;
  readonly posted: OpsRequest[];
  readonly events: () => RoomEvents;
  readonly focus: ReturnType<typeof vi.fn>;
  readonly respond: { next: (OpsResult | undefined)[] };
}
type OpsResult = typeof network | ReturnType<typeof http> | { ok: true; value: { rev: number; settled: QuestionId[] } };

function fakeApi(): Fake {
  const posted: OpsRequest[] = [];
  const respond: Fake['respond'] = { next: [] };
  let handlers: RoomEvents | undefined;
  let rev = 0;
  const focus = vi.fn(async () => ({ ok: true as const, value: true as const }));
  const api: RoomApi = {
    fetchRoom: vi.fn(async () => ({
      ok: true as const,
      value: { survey, hash: asSurveyHash('h1'), room, meta: meta() },
    })),
    postOps: vi.fn(async (body: OpsRequest) => {
      posted.push(body);
      const forced = respond.next.shift();
      if (forced) return forced;
      rev += 1;
      return { ok: true as const, value: { rev, settled: body.ops.map((o) => o.qid) } };
    }),
    postFocus: focus,
    submit: vi.fn(async () => ({ ok: true as const, value: true as const })),
    connect: vi.fn((events: RoomEvents) => {
      handlers = events;
      return { close() {} };
    }),
  };
  return {
    api,
    posted,
    focus,
    respond,
    events: () => {
      if (!handlers) throw new Error('SSE につながっていません');
      return handlers;
    },
  };
}

async function start(name: string | null = '私') {
  const fake = fakeApi();
  const { store } = createHarness(survey, {
    host: { deadline: null },
    collab: { api: fake.api, names: createMemoryNameStore(name) },
  });
  const stop = await startRoomSync(store, fake.api);
  return { ...fake, store, stop };
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const qids = (b: OpsRequest) => b.ops.map((o) => o.qid);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('自分の変更を送る', () => {
  it('同じ質問への続けた入力は、0.4 秒まとめて、最後の内容を 1 回だけ送る（名前・触っている質問つき）', async () => {
    const { store, posted, stop } = await start('田中');
    store.getState().focusQuestion(id('wish'), true);
    for (const text of ['あ', 'あい', 'あいう']) {
      store.getState().setValue(id('wish'), text);
      await tick(300); // 0.4 秒たたないうちに、続けて入力
    }
    expect(posted).toHaveLength(0);
    await tick(100);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ name: '田中', focus: 'wish' });
    expect(posted[0]?.ops).toHaveLength(1);
    expect(posted[0]?.ops[0]).toMatchObject({ qid: 'wish', entry: { status: 'answered', value: 'あいう' } });
    expect(store.getState().room?.unsent.size).toBe(0); // 受け付けられた
    stop();
  });

  it('質問ごとに、順に送る：先に直した質問が先。同時には、1 つだけ送る', async () => {
    const { store, posted, api, stop } = await start();
    const gate = Promise.withResolvers<void>();
    vi.mocked(api.postOps).mockImplementationOnce(async (body) => {
      posted.push(body);
      await gate.promise;
      return { ok: true as const, value: { rev: 1, settled: body.ops.map((o) => o.qid) } };
    });
    store.getState().setValue(id('tool'), 'excel');
    await tick(200);
    store.getState().setValue(id('load'), 4);
    await tick(450); // tool の分が、送られている（まだ応答がない）。load の 0.4 秒も、たった：順番を待つ
    expect(posted.map(qids)).toEqual([['tool']]);
    gate.resolve();
    await tick(0);
    expect(posted.map(qids)).toEqual([['tool'], ['load']]);
    stop();
  });

  it('つながらない間は、回答を画面に残して、3 秒ごとに、同じ順で、送り直す', async () => {
    const { store, posted, respond, stop } = await start();
    respond.next.push(network, network);
    store.getState().setValue(id('tool'), 'excel');
    await tick(200);
    store.getState().setValue(id('load'), 4);
    await tick(200);
    expect(posted.map(qids)).toEqual([['tool']]);
    expect(store.getState().link?.reachable).toBe(false);
    expect(store.getState().sheet.answers.tool).toEqual({ value: 'excel' });
    expect(store.getState().room?.unsent.size).toBe(2);

    await tick(3000);
    await tick(3000);
    // 失敗した分は、あとの質問と一緒に、同じ順（直した順）で、送り直す
    expect(posted.map(qids)).toEqual([['tool'], ['tool', 'load'], ['tool', 'load']]);
    expect(store.getState().room?.unsent.size).toBe(0);
    expect(store.getState().link?.reachable).toBe(true);
    stop();
  });

  it('SSE がつながり直したら、すぐ送り直す（3 秒を待たない）', async () => {
    const { store, posted, respond, events, stop } = await start();
    respond.next.push(network);
    store.getState().setValue(id('tool'), 'excel');
    await tick(400);
    expect(posted).toHaveLength(1);
    events().onTrouble();
    expect(store.getState().link?.reconnecting).toBe(true);
    events().onOpen();
    await tick(0);
    expect(posted).toHaveLength(2);
    expect(store.getState().link?.reconnecting).toBe(false);
    stop();
  });

  it('締め切り・公開停止（409）：送り直さず、読み取り専用になる', async () => {
    const { store, posted, respond, api, stop } = await start();
    vi.mocked(api.fetchRoom).mockResolvedValue({
      ok: true,
      value: { survey, hash: asSurveyHash('h1'), room, meta: meta({ closed: true, closeMessage: '終了' }) },
    });
    respond.next.push(http(409));
    store.getState().setValue(id('tool'), 'excel');
    await tick(400);
    await tick(10_000);
    expect(posted).toHaveLength(1);
    expect(store.getState().link).toMatchObject({ closed: true, closeMessage: '終了' });
    stop();
  });

  it('「反映する」で自分の変更を捨てた質問は、送らない', async () => {
    const { store, posted, events, stop } = await start();
    store.getState().focusQuestion(id('wish'), true);
    store.getState().setValue(id('wish'), '自分');
    events().onChange({
      rev: 1,
      participants: [],
      items: [
        {
          qid: id('wish'),
          entry: { id: 'wish', type: 'text', question: '', status: 'answered', value: '相手', text: '相手' },
          by: '田中',
          byPid: 'ot000000',
          at: '',
          rev: 1,
        },
      ],
    });
    expect(store.getState().room?.pending.wish?.by).toBe('田中');
    store.getState().acceptRemote(id('wish'));
    await tick(1000);
    expect(posted).toHaveLength(0);
    expect(store.getState().sheet.answers.wish).toEqual({ value: '相手' });
    stop();
  });
});

describe('触っている質問と、生きている知らせ', () => {
  it('名前を決めたあと、触った質問を知らせる（まとめて 1 回）。10 秒ごとに、同じ内容を知らせる', async () => {
    const { store, focus, stop } = await start('田中');
    store.getState().focusQuestion(id('tool'), false);
    store.getState().focusQuestion(id('pain'), false);
    await tick(200);
    expect(focus.mock.calls).toEqual([['田中', 'pain']]);
    await tick(10_000);
    expect(focus.mock.calls.at(-1)).toEqual(['田中', 'pain']);
    expect(focus.mock.calls.length).toBeGreaterThan(1);
    stop();
  });

  it('名前をまだ決めていない間は、何も知らせない', async () => {
    const { store, focus, stop } = await start(null);
    store.getState().focusQuestion(id('tool'), false);
    await tick(11_000);
    expect(focus).not.toHaveBeenCalled();
    store.getState().joinRoom('私');
    await tick(200);
    expect(focus.mock.calls).toEqual([['私', 'tool']]);
    stop();
  });
});

// 共同回答（フェーズ 2）：Hono のアプリを `app.request()` で。部屋は、インメモリ（`host dev`）と、Worker → Durable Object の経路（偽の storage・本物の SQL の D1）の両方に、同じものを流す。
import { describe, expect, it } from 'vitest';
import {
  type Answer,
  buildAnswersDoc,
  emptySheet,
  parseQuestionId,
  parseSurvey,
  type Survey,
  withAnswer,
} from '../../src/shared';
import { demoSurvey } from '../support/demo-survey';
import { SseReader } from '../support/sse';
import {
  durableObjectsAvailable,
  enter,
  type Harness,
  type Jar,
  json,
  makeHarness,
  ORIGIN,
  publish,
  ROOM_BACKENDS,
  type RoomBackend,
} from './harness';

// biome-ignore lint/suspicious/noExplicitAny: 応答の JSON を、たどって読むテスト
type Json = any;

const SID = 'ops';
const definition = () => ({ ...demoSurvey(), id: SID });
const parsed = parseSurvey(definition());
if (!parsed.ok) throw new Error('テスト用の定義が通りません');
const survey: Survey = parsed.value.survey;

/** 画面が作る `entry`（`buildAnswersDoc` の 1 件）。`answer` が null なら、空の回答 */
function entry(qid: string, answer: Answer): unknown {
  const id = parseQuestionId(qid);
  if (!id.ok) throw new Error(`質問 id が正しくありません: ${qid}`);
  return buildAnswersDoc(survey, withAnswer(emptySheet(), id.value, answer)).answers.find((e) => e.id === qid);
}
const op = (qid: string, answer: Answer | null) => ({ qid, entry: answer === null ? null : entry(qid, answer) });

interface Room {
  readonly h: Harness;
  readonly password: string;
  readonly alice: Jar;
  readonly bob: Jar;
}

async function openRoom(
  backend: RoomBackend,
  opts: { pingMs?: number; publishExtra?: Record<string, unknown> } = {},
): Promise<Room> {
  const h = makeHarness({ rooms: backend, pingMs: opts.pingMs });
  const published = await publish(h, definition(), { share: 'collaborate', ...opts.publishExtra });
  const password = String(published.password);
  return { h, password, alice: await enter(h, SID, password), bob: await enter(h, SID, password) };
}

const post = (r: Room, jar: Jar, path: string, body: unknown): Promise<Response> =>
  r.h.call(`/api/s/${SID}/${path}`, { cookie: jar.header(), json: body });
const ops = (r: Room, jar: Jar, name: string, list: unknown[], extra: Record<string, unknown> = {}) =>
  post(r, jar, 'room/ops', { name, ops: list, ...extra });
const room = async (r: Room, jar: Jar): Promise<Json> => {
  const res = await r.h.call(`/api/s/${SID}/room`, { cookie: jar.header() });
  expect(res.status).toBe(200);
  return json(res) as Promise<Json>;
};
const events = async (r: Room, jar: Jar, lastEventId?: string): Promise<SseReader> => {
  const res = await r.h.call(`/api/s/${SID}/room/events`, {
    cookie: jar.header(),
    headers: lastEventId === undefined ? {} : { 'last-event-id': lastEventId },
  });
  expect(res.status).toBe(200);
  return new SseReader(res);
};

const BACKENDS = ROOM_BACKENDS.filter((b) => b === 'memory' || durableObjectsAvailable);

describe.each(BACKENDS)('共同回答の部屋（%s）', (backend) => {
  describe('書き込み：質問ごとの後勝ち', () => {
    it('同じ質問への、交互の書き込み：rev は 1 つずつ進み、一番新しい書き込みが残る（by つき）', async () => {
      const r = await openRoom(backend);
      const writes = Array.from({ length: 10 }, (_, i) => ({
        jar: i % 2 === 0 ? r.alice : r.bob,
        name: i % 2 === 0 ? 'アリス' : 'ボブ',
        value: i % 2 === 0 ? 'excel' : 'paper',
      }));
      const results = await Promise.all(
        writes.map(async (w) => {
          const res = await ops(r, w.jar, w.name, [op('tool', { value: w.value })]);
          expect(res.status).toBe(200);
          const body = await json(res);
          return { ...w, rev: body.rev as number, applied: body.applied };
        }),
      );
      expect(results.map((x) => x.rev).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(results.every((x) => JSON.stringify(x.applied) === '["tool"]')).toBe(true);
      const last = results.reduce((a, b) => (b.rev > a.rev ? b : a));
      const { room: snap } = await room(r, r.alice);
      expect(snap.rev).toBe(10);
      expect(snap.answers.tool).toMatchObject({ by: last.name, rev: 10, entry: { value: last.value } });
      expect(snap.answers.tool.byPid).toMatch(/^[0-9a-f]{8}$/);
    });

    it('別々の質問を編集した 2 人：両方が残る。rev は書き込みごとに、質問の rev は、その書き込みの rev', async () => {
      const r = await openRoom(backend);
      expect(await json(await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' })]))).toMatchObject({ rev: 1 });
      expect(await json(await ops(r, r.bob, 'ボブ', [op('memo', { value: '手書き' })]))).toMatchObject({ rev: 2 });
      // 1 回に 2 つ：rev は 1 つだけ進む
      const both = await json(
        await ops(r, r.alice, 'アリス', [op('load', { value: 3 }), op('pain', { value: ['double'] })]),
      );
      expect(both).toMatchObject({ rev: 3, applied: ['load', 'pain'], rejected: [] });
      const { room: snap } = await room(r, r.bob);
      expect(Object.keys(snap.answers).sort()).toEqual(['load', 'memo', 'pain', 'tool']);
      expect(snap.answers.tool).toMatchObject({ by: 'アリス', rev: 1 });
      expect(snap.answers.memo).toMatchObject({ by: 'ボブ', rev: 2 });
      expect(snap.answers.load).toMatchObject({ by: 'アリス', rev: 3 });
      expect(snap.contributors).toEqual(['アリス', 'ボブ']);
    });

    it('null で、その質問の回答を消せる', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' }), op('memo', { value: 'あ' })]);
      await ops(r, r.bob, 'ボブ', [op('memo', null)]);
      const { room: snap } = await room(r, r.alice);
      expect(Object.keys(snap.answers)).toEqual(['tool']);
      expect(snap.rev).toBe(2);
    });

    it('不正な op は、その op だけ捨てる（rejected）。ほかの op・rev は、そのまま通る', async () => {
      const r = await openRoom(backend);
      const res = await ops(r, r.alice, 'アリス', [
        op('tool', { value: 'excel' }),
        { qid: 'nothing', entry: entry('memo', { value: 'x' }) }, // 定義にない質問
        { qid: 'memo', entry: entry('tool', { value: 'excel' }) }, // id が違う
        { qid: 'load', entry: { ...(entry('load', { value: 3 }) as object), type: 'text' } }, // 型が違う
        { qid: 'pain', entry: { ...(entry('pain', { value: ['double'] }) as object), value: ['no-such-option'] } }, // 選択肢にない値
        { qid: 'memo', entry: 'ただの文字' }, // entry の形が違う
        { qid: 'memo' }, // entry がない
        op('memo', { value: '残る' }),
      ]);
      expect(res.status).toBe(200);
      const body = await json(res);
      expect(body.rev).toBe(1);
      expect(body.applied).toEqual(['tool', 'memo']);
      expect((body.rejected as { qid: string }[]).map((x) => x.qid)).toEqual([
        'nothing',
        'memo',
        'load',
        'pain',
        'memo',
        'memo',
      ]);
      const { room: snap } = await room(r, r.alice);
      expect(Object.keys(snap.answers).sort()).toEqual(['memo', 'tool']);
      expect(snap.answers.memo.entry.value).toBe('残る');
    });

    it('全部が不正なら、rev は進まない。info の質問・空の ops も同じ', async () => {
      const r = await openRoom(backend);
      const res = await ops(r, r.alice, 'アリス', [{ qid: 'nothing', entry: null }]);
      expect(await json(res)).toMatchObject({ rev: 0, applied: [] });
      expect(await json(await ops(r, r.alice, 'アリス', []))).toMatchObject({ rev: 0, applied: [], rejected: [] });
      expect((await room(r, r.alice)).room.rev).toBe(0);
    });

    it('本文の検査：ops は 50 個まで・名前の長さと制御文字・ops が配列でない・256KB を超えたら 413', async () => {
      const r = await openRoom(backend);
      const fifty = Array.from({ length: 50 }, () => op('memo', { value: 'x' }));
      expect((await ops(r, r.alice, 'a', fifty)).status).toBe(200);
      expect((await ops(r, r.alice, 'a', [...fifty, op('memo', { value: 'x' })])).status).toBe(400);
      expect((await ops(r, r.alice, 'あ'.repeat(21), [])).status).toBe(400);
      expect((await ops(r, r.alice, 'a\u0007b', [])).status).toBe(400);
      expect((await ops(r, r.alice, 'あ'.repeat(20), [])).status).toBe(200);
      expect((await post(r, r.alice, 'room/ops', { name: 'a', ops: 'no' })).status).toBe(400);
      expect((await post(r, r.alice, 'room/ops', { name: 'a', ops: [{ entry: null }] })).status).toBe(400);
      expect((await post(r, r.alice, 'room/ops', { name: 'a', ops: [], focus: 'bad id!' })).status).toBe(400);
      const big = await ops(r, r.alice, 'a', [op('memo', { value: 'x'.repeat(300_000) })]);
      expect(big.status).toBe(413);
    });

    it('1 人（クッキー）あたり、10 秒に 30 回まで：31 回目は 429。別の人・10 秒あとは通る', async () => {
      const r = await openRoom(backend);
      for (let i = 0; i < 30; i++) expect((await ops(r, r.alice, 'a', [])).status, `${i + 1} 回目`).toBe(200);
      const limited = await ops(r, r.alice, 'a', [op('memo', { value: 'x' })]);
      expect(limited.status).toBe(429);
      expect((await room(r, r.bob)).room.rev).toBe(0); // 弾いたものは、書かれていない
      expect((await ops(r, r.bob, 'b', [op('memo', { value: 'y' })])).status).toBe(200);
      r.h.advance(10_001);
      expect((await ops(r, r.alice, 'a', [])).status).toBe(200);
    });
  });

  describe('入れる人・公開の状態', () => {
    it('クッキーがなければ 401（部屋のどの経路も）。パスワードを変えると、古いクッキーは使えない', async () => {
      const r = await openRoom(backend);
      for (const [method, path] of [
        ['GET', 'room'],
        ['GET', 'room/events'],
        ['POST', 'room/ops'],
        ['POST', 'room/focus'],
        ['POST', 'submit'],
      ] as const) {
        const res = await r.h.call(`/api/s/${SID}/${path}`, { method, ...(method === 'POST' ? { json: {} } : {}) });
        expect(res.status, path).toBe(401);
      }
      await r.h.admin(`/api/admin/surveys/${SID}/password`, { json: { password: 'new-pass' } });
      expect((await r.h.call(`/api/s/${SID}/room`, { cookie: r.alice.header() })).status).toBe(401);
    });

    it('CSRF：X-Requested-With がなければ 403。Origin が違えば 403（GET の部屋・SSE は、読み取り）', async () => {
      const r = await openRoom(backend);
      const body = { name: 'a', ops: [] };
      for (const path of ['room/ops', 'room/focus', 'submit']) {
        const noHeader = await r.h.call(`/api/s/${SID}/${path}`, { cookie: r.alice.header(), json: body, csrf: false });
        expect(noHeader.status, path).toBe(403);
        const foreign = await r.h.call(`/api/s/${SID}/${path}`, {
          cookie: r.alice.header(),
          json: body,
          headers: { origin: 'https://evil.example' },
        });
        expect(foreign.status, path).toBe(403);
        const same = await r.h.call(`/api/s/${SID}/${path}`, {
          cookie: r.alice.header(),
          json: body,
          headers: { origin: ORIGIN },
        });
        expect(same.status, path).not.toBe(403);
      }
      expect((await room(r, r.alice)).room.rev).toBe(0);
    });

    it('参照のみ（closed）：書き込み・focus・提出は 409。部屋は読める（meta.closed・一言）。期限切れも同じ', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' })]);
      await r.h.admin(`/api/admin/surveys/${SID}/close`, { json: { message: '終了しました' } });
      for (const [path, body] of [
        ['room/ops', { name: 'a', ops: [op('memo', { value: 'x' })] }],
        ['room/focus', { name: 'a', qid: 'memo' }],
        ['submit', {}],
      ] as const) {
        const res = await post(r, r.alice, path, body);
        expect(res.status, path).toBe(409);
        expect(await json(res)).toMatchObject({ kind: 'closed' });
      }
      const view = await room(r, r.bob);
      expect(view.meta).toMatchObject({
        closed: true,
        closeMessage: '終了しました',
        share: 'collaborate',
        mode: 'host',
      });
      expect(view.room.answers.tool.entry.value).toBe('excel');
      expect(view.room.answers.memo).toBeUndefined();

      await r.h.admin(`/api/admin/surveys/${SID}/open`, { json: { deadline: '2026-12-06T01:00:00.000Z' } });
      expect((await ops(r, r.alice, 'a', [])).status).toBe(200);
      r.h.advance(2 * 60 * 60 * 1000);
      expect((await ops(r, r.alice, 'a', [])).status).toBe(409);
      expect((await room(r, r.alice)).meta).toMatchObject({ closed: true, expired: true });
    });

    it('閲覧禁止（hidden）：部屋のどの経路も 404（存在を知らせない）。戻せば、回答は残っている', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' })]);
      await r.h.admin(`/api/admin/surveys/${SID}/hide`, { method: 'POST' });
      for (const [method, path] of [
        ['GET', 'room'],
        ['GET', 'room/events'],
        ['POST', 'room/ops'],
        ['POST', 'room/focus'],
        ['POST', 'submit'],
      ] as const) {
        const res = await r.h.call(`/api/s/${SID}/${path}`, {
          method,
          cookie: r.alice.header(),
          ...(method === 'POST' ? { json: { name: 'a', ops: [], qid: null } } : {}),
        });
        expect(res.status, path).toBe(404);
      }
      await r.h.admin(`/api/admin/surveys/${SID}/open`, { method: 'POST' });
      expect((await room(r, r.alice)).room.answers.tool.entry.value).toBe('excel');
    });
  });

  describe('参加者（編集中）', () => {
    it('focus と ops の focus が反映される。名前が空なら「匿名」。30 秒知らせがなければ消える', async () => {
      const r = await openRoom(backend);
      const first = await room(r, r.alice);
      expect(first.you).toMatch(/^[0-9a-f]{8}$/);
      const focus = await post(r, r.alice, 'room/focus', { name: 'アリス', qid: 'tool' });
      expect(focus.status).toBe(204);
      expect((await post(r, r.bob, 'room/focus', { name: '  ', qid: null })).status).toBe(204);
      await ops(r, r.bob, '', [], { focus: 'memo' });
      let view = await room(r, r.alice);
      expect(view.room.participants).toEqual([
        expect.objectContaining({ pid: first.you, name: 'アリス', focus: 'tool' }),
        expect.objectContaining({ name: '匿名', focus: 'memo' }),
      ]);
      r.h.advance(20_000);
      await post(r, r.alice, 'room/focus', { name: 'アリス', qid: 'tool' });
      r.h.advance(11_000); // ボブは最後から 31 秒
      view = await room(r, r.alice);
      expect(view.room.participants).toEqual([expect.objectContaining({ name: 'アリス', focus: 'tool' })]);
      // 戻ってきたボブは、「編集中」が消えた状態から
      await post(r, r.bob, 'room/focus', { name: 'ボブ', qid: null });
      view = await room(r, r.alice);
      expect(view.room.participants.map((p: { name: string }) => p.name)).toEqual(['アリス', 'ボブ']);
    });
  });

  describe('SSE', () => {
    it('ヘッダー・最初の snapshot（id=rev・you つき）・他の人の変更が change で届く・presence・提出', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' })]);
      const res = await r.h.call(`/api/s/${SID}/room/events`, { cookie: r.bob.header() });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('x-accel-buffering')).toBe('no');
      const sse = new SseReader(res);
      const snap = await sse.expect('snapshot');
      expect(snap.id).toBe('1');
      const bobId = (await room(r, r.bob)).you;
      expect(snap.data).toMatchObject({ rev: 1, you: bobId, answers: { tool: { by: 'アリス' } } });

      await ops(r, r.alice, 'アリス', [op('memo', { value: '書いた' })], { focus: 'memo' });
      const change = await sse.expect('change');
      expect(change.id).toBe('2');
      expect(change.data).toMatchObject({
        kind: 'change',
        rev: 2,
        changes: [{ qid: 'memo', by: 'アリス', entry: { value: '書いた' } }],
        participants: [{ name: 'アリス', focus: 'memo' }],
      });

      await post(r, r.bob, 'room/focus', { name: 'ボブ', qid: 'load' });
      const presence = await sse.expect('presence');
      expect(presence.data.participants).toEqual([
        expect.objectContaining({ name: 'アリス' }),
        expect.objectContaining({ name: 'ボブ', focus: 'load' }),
      ]);

      await post(r, r.alice, 'submit', { name: 'アリス' });
      const submitted = await sse.expect('submitted');
      expect(submitted.data).toMatchObject({ kind: 'submitted', by: 'アリス', rev: 2 });
      expect(typeof submitted.data.submittedAt).toBe('string');
      await sse.cancel();
    });

    it('Last-Event-ID で再接続：差分があれば change（消した質問も）、なければ（同じ rev・先の rev・壊れた値）snapshot', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' })]);
      await ops(r, r.alice, 'アリス', [op('memo', { value: 'あ' })]);
      await ops(r, r.alice, 'アリス', [op('pain', { value: ['double'] })]);
      await ops(r, r.bob, 'ボブ', [op('memo', null), op('tool', { value: 'paper' })]);

      const resumed = await events(r, r.bob, '2');
      const change = await resumed.expect('change');
      expect(change.id).toBe('4');
      expect(change.data.rev).toBe(4);
      const changes = change.data.changes as { qid: string; entry: unknown; by: string }[];
      expect(changes.map((c) => c.qid).sort()).toEqual(['memo', 'pain', 'tool']);
      expect(changes.find((c) => c.qid === 'memo')).toMatchObject({ entry: null, by: 'ボブ' });
      expect(changes.find((c) => c.qid === 'tool')).toMatchObject({ by: 'ボブ', entry: { value: 'paper' } });
      await resumed.cancel();

      for (const last of ['4', '99', 'abc', '']) {
        const sse = await events(r, r.bob, last);
        const snap = await sse.expect('snapshot');
        expect(snap.data.rev, `Last-Event-ID: ${last}`).toBe(4);
        await sse.cancel();
      }
    });

    it('20 秒ごとの `: ping`（テストは短くする）', async () => {
      const r = await openRoom(backend, { pingMs: 20 });
      const sse = await events(r, r.alice);
      await sse.expect('snapshot');
      expect(await sse.nextOrPing()).toBe('ping');
      expect(await sse.nextOrPing()).toBe('ping');
      await sse.cancel();
    });

    it('参加者の期限切れは、ping のついでに presence で届く', async () => {
      const r = await openRoom(backend, { pingMs: 20 });
      await post(r, r.bob, 'room/focus', { name: 'ボブ', qid: null });
      const sse = await events(r, r.alice);
      const snap = await sse.expect('snapshot');
      expect(snap.data.participants).toEqual([expect.objectContaining({ name: 'ボブ' })]);
      r.h.advance(31_000);
      const presence = await sse.expect('presence');
      expect(presence.data.participants).toEqual([]);
      await sse.cancel();
    });

    it('管理者が公開停止・閲覧禁止・削除にすると、closed を送って、ストリームが終わる。つなぎ直しても、snapshot のあとに closed', async () => {
      for (const action of ['close', 'hide'] as const) {
        const r = await openRoom(backend);
        const sse = await events(r, r.alice);
        await sse.expect('snapshot');
        await r.h.admin(`/api/admin/surveys/${SID}/${action}`, {
          json: action === 'close' ? { message: '終わり' } : {},
        });
        const closed = await sse.expect('closed');
        expect(closed.data).toMatchObject({ kind: 'closed', message: action === 'close' ? '終わり' : '' });
        expect(await sse.next()).toBeUndefined();
        if (action === 'close') {
          const again = await events(r, r.bob);
          await again.expect('snapshot');
          expect(await again.expect('closed')).toMatchObject({ data: { message: '終わり' } });
          expect(await again.next()).toBeUndefined();
        }
      }
      const r = await openRoom(backend);
      const sse = await events(r, r.alice);
      await sse.expect('snapshot');
      await r.h.admin(`/api/admin/surveys/${SID}?confirm=${SID}`, { method: 'DELETE' });
      await sse.expect('closed');
      expect(await sse.next()).toBeUndefined();
    });

    it('期限が来ると、ping のついでに closed が届いて、終わる', async () => {
      const r = await openRoom(backend, { pingMs: 20, publishExtra: { deadline: '2026-12-06T01:00:00.000Z' } });
      const sse = await events(r, r.alice);
      await sse.expect('snapshot');
      r.h.advance(2 * 60 * 60 * 1000);
      expect(await sse.expect('closed')).toMatchObject({ data: { message: '' } });
      expect(await sse.next()).toBeUndefined();
    });

    it('読み手が切れたら（cancel）、購読を片づける：切れたあとの書き込みが、エラーにならない', async () => {
      const r = await openRoom(backend, { pingMs: 20 });
      const sse = await events(r, r.alice);
      await sse.expect('snapshot');
      await sse.cancel();
      expect((await ops(r, r.bob, 'ボブ', [op('tool', { value: 'paper' })])).status).toBe(200);
      expect((await room(r, r.bob)).room.rev).toBe(1);
    });
  });

  describe('管理画面への書き写し（pid:"room"）', () => {
    it('ops のたびに、rid:"room" の 1 件が更新される：contributors（新しい順）・集計・CSV・提出', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' }), op('load', { value: 4 })]);
      await ops(r, r.bob, 'ボブ', [op('memo', { value: '引き継ぎが大変です' }), op('tool', { value: 'paper' })]);
      await ops(r, r.alice, 'アリス', [op('pain', { value: ['lost'] })]);

      const list = await json(await r.h.admin(`/api/admin/surveys/${SID}/responses`));
      const responses = list.responses as Json[];
      expect(responses).toHaveLength(1);
      expect(responses[0]).toMatchObject({ rid: 'room', status: 'partial', submittedAt: null });
      expect(responses[0]?.contributors).toEqual(['アリス', 'ボブ']);
      const answers = Object.fromEntries((responses[0]?.doc.answers ?? []).map((e: Json) => [e.id, e]));
      expect(answers.tool).toMatchObject({ status: 'answered', value: 'paper' });
      expect(answers.load).toMatchObject({ status: 'answered', value: 4 });
      expect(answers.memo).toMatchObject({ status: 'answered', text: '引き継ぎが大変です' });
      expect(answers.pain).toMatchObject({ value: ['lost'] });

      const aggregate = await json(await r.h.admin(`/api/admin/surveys/${SID}/aggregate`));
      expect(aggregate.respondents).toEqual({ total: 1, submitted: 0, partial: 1 });
      const tool = (aggregate.questions as Json[]).find((q) => q.id === 'tool');
      expect(tool?.n).toBe(1);

      const csv = await (await r.h.admin(`/api/admin/surveys/${SID}/table.csv`)).text();
      const rows = csv.trim().split('\n');
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatch(/^room,partial,,/);
      expect(rows[1]).toContain('引き継ぎが大変です');

      const listed: Json[] = await (await r.h.admin('/api/admin/surveys')).json();
      expect(listed.find((x) => x.id === SID)?.respondents).toEqual({ total: 1, submitted: 0, partial: 1 });

      // 提出：誰でも。submittedAt が付く。あとの編集で、提出の印は消えない。何度でも提出できる
      const submit = await post(r, r.bob, 'submit', { name: 'ボブ' });
      expect(submit.status).toBe(200);
      const submitted = await json(submit);
      expect(typeof submitted.submittedAt).toBe('string');
      await ops(r, r.alice, 'アリス', [op('memo', { value: '直した' })]);
      const after = (await json(await r.h.admin(`/api/admin/surveys/${SID}/responses`))).responses as Json[];
      expect(after[0]).toMatchObject({ rid: 'room', status: 'submitted', submittedAt: submitted.submittedAt });
      expect((await room(r, r.alice)).meta).toMatchObject({ submitted: true, submittedAt: submitted.submittedAt });
      expect((await post(r, r.alice, 'submit', {})).status).toBe(200);
    });

    it('提出は、必須が足りなくても受け付ける（配布と同じ）。名前の本文なしでもよい', async () => {
      const r = await openRoom(backend);
      const res = await r.h.call(`/api/s/${SID}/submit`, { cookie: r.alice.header(), method: 'POST' });
      expect(res.status).toBe(200);
      const list = (await json(await r.h.admin(`/api/admin/surveys/${SID}/responses`))).responses as Json[];
      expect(list[0]).toMatchObject({ rid: 'room', status: 'submitted' });
      expect(list[0]?.doc.status).toBe('partial'); // 必須（tool）が未回答
    });

    it('定義を force で変えると、書き写した回答も、新しい定義で作り直される', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' })]);
      const changed = definition();
      const q = changed.sections[0]?.questions[0];
      if (q === undefined) throw new Error('質問がありません');
      q.title = '新しい質問文';
      await publish(r.h, changed, { share: 'collaborate' }, '?force=1');
      const list = (await json(await r.h.admin(`/api/admin/surveys/${SID}/responses`))).responses as Json[];
      expect(list[0]?.doc.answers[0]).toMatchObject({ id: 'tool', question: '新しい質問文', value: 'excel' });
    });
  });

  describe('削除・保存', () => {
    it('アンケートを消すと、部屋も消える：同じ id で公開し直しても、前の回答は出ない', async () => {
      const r = await openRoom(backend);
      await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' })]);
      expect((await r.h.admin(`/api/admin/surveys/${SID}?confirm=${SID}`, { method: 'DELETE' })).status).toBe(200);
      const again = await publish(r.h, definition(), { share: 'collaborate' });
      const jar = await enter(r.h, SID, String(again.password));
      const view = await room(r, jar);
      expect(view.room.rev).toBe(0);
      expect(view.room.answers).toEqual({});
      expect(await json(await r.h.admin(`/api/admin/surveys/${SID}/responses`))).toMatchObject({ responses: [] });
    });
  });

  describe('配布は、変わらない', () => {
    it('配布のアンケートの提出・保存は、これまでどおり（共同回答の部屋は、使わない）', async () => {
      const h = makeHarness({ rooms: backend });
      const { password } = await publish(h, { ...definition(), id: 'dist' });
      const jar = await enter(h, 'dist', String(password));
      const put = await h.call('/api/s/dist/state', {
        method: 'PUT',
        cookie: jar.header(),
        json: { answers: { tool: { value: 'excel' } }, finished: false },
      });
      expect(put.status).toBe(200);
      const submit = await h.call('/api/s/dist/submit', {
        cookie: jar.header(),
        json: { answers: { tool: { value: 'excel' } }, finished: true },
      });
      expect(await json(submit)).toMatchObject({ ok: true });
      const list = (await json(await h.admin('/api/admin/surveys/dist/responses'))).responses as Json[];
      expect(list).toHaveLength(1);
      expect(list[0]?.rid).toMatch(/^[0-9a-f]{8}$/);
      expect(list[0]).not.toHaveProperty('contributors');
    });
  });
});

describe.skipIf(!durableObjectsAvailable)('Durable Object：保存（退避・再起動）', () => {
  it('DO のメモリが消えても（evict）、保存した部屋が戻る：回答・rev・提出・貢献者。続きの書き込みは rev が続く', async () => {
    const r = await openRoom('durable-object');
    await ops(r, r.alice, 'アリス', [op('tool', { value: 'excel' }), op('memo', { value: 'あ' })]);
    await ops(r, r.bob, 'ボブ', [op('memo', null)]);
    await post(r, r.bob, 'submit', { name: 'ボブ' });
    const before = (await room(r, r.alice)).room;
    r.h.namespace?.evict();
    const after = (await room(r, r.alice)).room;
    expect(after.rev).toBe(before.rev);
    expect(after.answers).toEqual(before.answers);
    expect(after).toMatchObject({ submittedBy: 'ボブ', contributors: ['ボブ', 'アリス'], startedAt: before.startedAt });
    expect(await json(await ops(r, r.alice, 'アリス', [op('load', { value: 2 })]))).toMatchObject({ rev: 3 });
    // 消した質問（墓石）も、保存されている：つなぎ直しの差分に出る
    r.h.namespace?.evict();
    const sse = await events(r, r.bob, '1');
    const change = await sse.expect('change');
    expect((change.data.changes as { qid: string; entry: unknown }[]).find((c) => c.qid === 'memo')?.entry).toBeNull();
    await sse.cancel();
  });
});

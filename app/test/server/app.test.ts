// Hono のルート：`app.request()` で、ポートを開かずに HTTP の契約を確かめる（合言葉・Host・Origin・state・submit・more・SSE）。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';
import { FileSessionLock, FileSessionRepository } from '../../src/server/file-repository';
import { ScreenHub } from '../../src/server/hub';
import { hashSurvey, openSession, type SessionId } from '../../src/shared';
import { compareSurvey, demoSurvey, designOption, someAnswers, stateBody } from '../support/demo-survey';
import { memoryDeps, sessionId } from '../support/fakes';
import { jsonScript, makePublicDir } from '../support/public-dir';
import { rmTmp, tmpDir } from '../support/tmp';

const PORT = 24680;
const TOKEN = 'a'.repeat(48);
const SESSION = 'demo-survey';
const UI = 'design-deck';
const ORIGIN = `http://127.0.0.1:${PORT}`;

let dir: string;
let root: string;
let repo: FileSessionRepository;
let hub: ScreenHub;
let app: ReturnType<typeof createApp>;
let cookie: string;
const open: { cancel(): Promise<void> }[] = [];

beforeEach(async () => {
  dir = tmpDir();
  root = path.join(dir, 'project');
  fs.mkdirSync(root);
  repo = new FileSessionRepository(root);
  hub = new ScreenHub();
  app = createApp({
    sessions: repo,
    lock: new FileSessionLock(root),
    clock: memoryDeps().clock,
    hub,
    token: TOKEN,
    port: PORT,
    publicDir: makePublicDir(path.join(dir, 'public')),
    pingMs: 5,
    bodyLimit: 4096,
  });
  const deps = { ...memoryDeps(), sessions: repo, lock: new FileSessionLock(root) };
  for (const raw of [demoSurvey(), compareSurvey()]) {
    const r = await openSession(deps, { raw, baseDir: null, reset: false });
    if (!r.ok) throw new Error('open');
  }
  cookie = `oshiete_t_${PORT}=${TOKEN}`;
});

afterEach(async () => {
  for (const r of open.splice(0)) await r.cancel();
  rmTmp(dir);
});

interface Call {
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
  readonly cookie?: string | null;
}

async function call(method: string, p: string, c: Call = {}): Promise<Response> {
  const headers: Record<string, string> = { host: `127.0.0.1:${PORT}`, ...c.headers };
  const ck = c.cookie === undefined ? cookie : c.cookie;
  if (ck) headers.cookie = ck;
  const body = c.body === undefined ? undefined : typeof c.body === 'string' ? c.body : JSON.stringify(c.body);
  return app.request(p, { method, headers, body });
}

const jsonOf = async (r: Response): Promise<Record<string, unknown>> => (await r.json()) as Record<string, unknown>;
const stateUrl = (s = SESSION) => `/api/s/${s}/state`;
const withOrigin = { origin: ORIGIN };

/** SSE を読む（届いた出来事の名前で、待つ） */
async function sse(p: string) {
  const res = await call('GET', p);
  const reader = res.body?.getReader();
  if (!reader) throw new Error('本文がありません');
  open.push(reader);
  const decoder = new TextDecoder();
  const events: { event: string; data: unknown; comment: string | null }[] = [];
  let buf = '';
  let cursor = 0;
  return {
    res,
    async next(name: string): Promise<unknown> {
      for (;;) {
        for (let i = cursor; i < events.length; i++) {
          if (events[i]?.event === name) {
            cursor = i + 1;
            return events[i]?.data;
          }
        }
        const chunk = await reader.read();
        if (chunk.done) throw new Error(`SSE が終わりました（${events.map((e) => e.event).join(',')}）`);
        buf += decoder.decode(chunk.value, { stream: true });
        let at = buf.indexOf('\n\n');
        while (at >= 0) {
          const block = buf.slice(0, at);
          buf = buf.slice(at + 2);
          const ev = { event: 'message', data: null as unknown, comment: null as string | null };
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) ev.event = line.slice(6).trim();
            else if (line.startsWith('data:')) ev.data = JSON.parse(line.slice(5));
            else if (line.startsWith(':')) {
              ev.comment = line.slice(1).trim();
              ev.event = 'comment';
            } else if (line.startsWith('retry:')) ev.event = 'retry';
          }
          events.push(ev);
          at = buf.indexOf('\n\n');
        }
      }
    },
  };
}

describe('認証（合言葉・Host・Origin）', () => {
  it('合言葉なしは 401。間違った合言葉・Cookie も 401（画面・API・mermaid）', async () => {
    expect((await call('GET', stateUrl(), { cookie: null })).status).toBe(401);
    expect((await call('GET', `/s/${SESSION}`, { cookie: null })).status).toBe(401);
    expect((await call('GET', `/s/${SESSION}?t=wrong`, { cookie: null })).status).toBe(401);
    expect((await call('GET', stateUrl(), { cookie: 'oshiete_t=wrong' })).status).toBe(401);
    expect((await call('GET', stateUrl(), { cookie: `oshiete_t_${PORT}=wrong` })).status).toBe(401);
    expect((await call('GET', '/vendor/mermaid.min.js', { cookie: null })).status).toBe(401);
    // 別のポートの Cookie 名は、効かない（Cookie は、ポートで分かれないので、名前にポートを入れる）
    expect((await call('GET', stateUrl(), { cookie: `oshiete_t_${PORT + 1}=${TOKEN}` })).status).toBe(401);
    // CLI 用のヘッダ
    expect((await call('GET', stateUrl(), { cookie: null, headers: { 'x-oshiete-token': TOKEN } })).status).toBe(200);
  });

  it('Host が違えば 403（evil・ポート違い・ポートなし）。localhost:<port> は通る', async () => {
    for (const host of ['evil.example', `evil.example:${PORT}`, `127.0.0.1:${PORT + 1}`, '127.0.0.1', '']) {
      const r = await call('GET', `/s/${SESSION}?t=${TOKEN}`, { cookie: null, headers: { host } });
      expect(r.status, host).toBe(403);
    }
    const local = await call('GET', `/s/${SESSION}?t=${TOKEN}&x=1`, {
      cookie: null,
      headers: { host: `localhost:${PORT}` },
    });
    expect(local.status).toBe(302);
    expect((await call('GET', stateUrl(), { headers: { host: `LOCALHOST:${PORT}` } })).status).toBe(200);
  });

  it('?t= の合言葉を Cookie に移して、?t= 無しの URL へ 302（ほかの問い合わせは残す）', async () => {
    const r = await call('GET', `/s/${SESSION}?t=${TOKEN}&x=1`, { cookie: null });
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe(`/s/${SESSION}?x=1`);
    expect(r.headers.get('set-cookie')).toBe(`oshiete_t_${PORT}=${TOKEN}; HttpOnly; SameSite=Strict; Path=/`);
    expect(await r.text()).not.toContain(TOKEN);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });

  it('画面：プレースホルダが埋まり、AI 専用のキーも合言葉も入らない', async () => {
    const r = await call('GET', `/s/${SESSION}`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/text\/html/);
    const html = await r.text();
    expect(html).not.toMatch(/__[A-Z_]+__/);
    expect(html).toContain('FAKE-ENGINE');
    expect(html).toContain('<title>業務ヒアリング</title>');
    expect(jsonScript(html, 'oshiete-live')).toEqual({ session: SESSION, api: `/api/s/${SESSION}` });
    expect((jsonScript(html, 'oshiete-meta') as { hash: string }).hash).toBe(hashSurvey(demoSurvey()));
    expect(html).not.toContain('SECRET-');
    expect(html).not.toContain(TOKEN);
    expect(html).not.toContain('FAKE-MERMAID'); // AI モードは、mermaid を埋めない（/vendor/mermaid.min.js を、画面が読む）
    expect(html).not.toContain('globalThis.__mermaid');
    expect((await call('GET', `/s/${SESSION}`, { headers: { 'content-type': 'x' } })).status).toBe(200);
    expect((await call('POST', `/s/${SESSION}`, { headers: withOrigin })).status).toBe(405);
  });

  it('知らないセッション・不正なセッション名は 404（パスの組み立てに使わない）', async () => {
    expect((await call('GET', '/s/nothing-here')).status).toBe(404);
    expect((await call('GET', '/api/s/..%2F..%2Fetc/state')).status).toBe(404);
    expect((await call('GET', '/api/s/%2e%2e/state')).status).toBe(404);
    expect((await call('GET', '/api/s/Demo_Survey/state')).status).toBe(404);
    expect((await call('GET', '/api/s/%E0%A4%A/state')).status).toBe(404);
    expect((await call('GET', '/api/unknown')).status).toBe(404);
    expect((await call('GET', '/favicon.ico', { cookie: null })).status).toBe(204);
  });

  it('mermaid を配る。ping は合言葉が要る', async () => {
    const m = await call('GET', '/vendor/mermaid.min.js');
    expect(m.status).toBe(200);
    expect(m.headers.get('content-type')).toMatch(/javascript/);
    expect(await m.text()).toContain('globalThis.__mermaid');
    expect((await call('POST', '/vendor/mermaid.min.js', { headers: withOrigin })).status).toBe(405);
    expect(await jsonOf(await call('GET', '/api/ping'))).toMatchObject({ ok: true });
    expect((await call('GET', '/api/ping', { cookie: null })).status).toBe(401);
  });
});

describe('state（自動保存）', () => {
  it('GET：顧客向けの定義・ハッシュ・回答・meta（AI 専用のキーは含まない）', async () => {
    const r = await call('GET', stateUrl());
    expect(r.status).toBe(200);
    const j = await jsonOf(r);
    expect(Object.keys(j).sort()).toEqual(['hash', 'meta', 'state', 'survey']);
    expect(j.meta).toEqual({
      closed: false,
      closeMessage: '',
      round: 1,
      waiting: false,
      pendingRound: null,
      pendingMore: null,
      notice: null,
      messages: [],
    });
    expect(JSON.stringify(j.survey)).not.toContain('SECRET-');
    expect(j.hash).toBe(hashSurvey(demoSurvey()));
    expect(j.state).toMatchObject({ answers: {}, respondent: '', finished: false });
  });

  it('PUT：保存して、GET で返る（知らない質問・キーは捨てる）。state.json に残る', async () => {
    const body = stateBody({ tool: { value: 'excel' }, ghost: { value: 1 }, pain: { value: ['double'], junk: 1 } });
    const put = await call('PUT', stateUrl(), { body, headers: { ...withOrigin, 'content-type': 'application/json' } });
    expect(put.status).toBe(200);
    const j = await jsonOf(put);
    expect(j.ok).toBe(true);
    expect(Number.isNaN(Date.parse(String(j.updatedAt)))).toBe(false);
    const got = await jsonOf(await call('GET', stateUrl()));
    expect((got.state as { answers: unknown }).answers).toEqual({
      tool: { value: 'excel' },
      pain: { value: ['double'] },
    });
    expect((got.state as { updatedAt: unknown }).updatedAt).toBe(j.updatedAt);
    const onDisk = JSON.parse(fs.readFileSync(path.join(root, '.oshiete', SESSION, 'state.json'), 'utf8'));
    expect(onDisk.answers.tool.value).toBe('excel');
  });

  it('別のオリジンからの書き込みは 403（保存されない）。Origin なし（curl など）は、合言葉があれば通る', async () => {
    const evil = await call('PUT', stateUrl(), {
      body: stateBody({ tool: { value: 'paper' } }),
      headers: { origin: 'http://evil.example' },
    });
    expect(evil.status).toBe(403);
    expect((await call('PUT', stateUrl(), { body: {}, headers: { origin: 'null' } })).status).toBe(403);
    expect(
      (
        await call('POST', `/api/s/${SESSION}/submit`, {
          body: stateBody({}),
          headers: { origin: 'http://evil.example' },
        })
      ).status,
    ).toBe(403);
    expect(((await jsonOf(await call('GET', stateUrl()))).state as { answers: object }).answers).toEqual({});
    expect((await call('PUT', stateUrl(), { body: stateBody({ tool: { value: 'excel' } }) })).status).toBe(200);
    expect(
      (await call('PUT', stateUrl(), { body: stateBody({}), headers: { origin: `http://localhost:${PORT}` } })).status,
    ).toBe(200);
  });

  it('壊れた本文は 400（JSON でない・空・answers が配列・値の形が違う）。大きすぎる本文は 413', async () => {
    expect((await call('PUT', stateUrl(), { body: '{ broken' })).status).toBe(400);
    expect((await call('PUT', stateUrl(), { body: '' })).status).toBe(400);
    const arr = await call('PUT', stateUrl(), { body: { answers: [] } });
    expect(arr.status).toBe(400);
    expect(String((await jsonOf(arr)).error)).toContain('answers');
    expect((await call('PUT', stateUrl(), { body: { answers: { tool: { value: { a: { b: 1 } } } } } })).status).toBe(
      400,
    );
    const big = await call('PUT', stateUrl(), { body: 'x'.repeat(5000) });
    expect(big.status).toBe(413);
    expect(big.headers.get('connection')).toBe('close');
    const declared = await call('PUT', stateUrl(), { body: '{}', headers: { 'content-length': '999999' } });
    expect(declared.status).toBe(413);
    expect((await call('GET', stateUrl())).status).toBe(200);
    expect((await call('DELETE', stateUrl(), { headers: withOrigin })).status).toBe(405);
  });
});

describe('submit', () => {
  it('round 1 が未処理になり、回答ファイルが書かれる。再送信は同じ round を更新する', async () => {
    const answers = someAnswers();
    const first = await call('POST', `/api/s/${SESSION}/submit`, { body: stateBody(answers), headers: withOrigin });
    expect(first.status).toBe(200);
    const j = await jsonOf(first);
    expect(j).toMatchObject({ ok: true, round: 1, changedIds: [] });
    expect((j.newIds as string[]).sort()).toEqual(['load', 'memo', 'pain', 'tool']);
    const sdir = path.join(root, '.oshiete', SESSION);
    for (const f of ['rounds/001.md', 'rounds/001.json', 'answers.md'])
      expect(fs.existsSync(path.join(sdir, f)), f).toBe(true);
    const state = await jsonOf(await call('GET', stateUrl()));
    expect(state.meta).toMatchObject({ waiting: true, pendingRound: 1 });

    const again = await call('POST', `/api/s/${SESSION}/submit`, {
      body: stateBody(someAnswers({ tool: { value: 'paper' } })),
    });
    expect((await jsonOf(again)).round).toBe(1);
    expect(fs.readFileSync(path.join(sdir, 'rounds', '001.md'), 'utf8')).toContain('**紙**');
    expect(fs.readFileSync(path.join(sdir, 'answers.md'), 'utf8')).toBe(
      fs.readFileSync(path.join(sdir, 'rounds', '001.md'), 'utf8'),
    );
    expect(JSON.parse(fs.readFileSync(path.join(sdir, 'meta.json'), 'utf8')).rounds).toHaveLength(1);
    expect((await call('POST', `/api/s/${SESSION}/submit`, { body: { answers: [] } })).status).toBe(400);
    expect((await call('GET', `/api/s/${SESSION}/submit`)).status).toBe(405);
  });

  it('途中までの送信（必須が未回答・空の回答）も受ける', async () => {
    const r = await call('POST', `/api/s/${SESSION}/submit`, {
      body: stateBody({ memo: { value: '途中です' } }),
      headers: withOrigin,
    });
    expect(r.status).toBe(200);
    expect(await jsonOf(r)).toMatchObject({ ok: true, round: 1, newIds: ['memo'] });
    expect((await call('POST', `/api/s/${SESSION}/submit`, { body: stateBody({}) })).status).toBe(200);
  });

  it('終了したセッションへの送信は 409', async () => {
    expect(
      (await call('POST', `/api/s/${SESSION}/close`, { body: { message: '終わります' }, headers: withOrigin })).status,
    ).toBe(200);
    const r = await call('POST', `/api/s/${SESSION}/submit`, { body: stateBody({}) });
    expect(r.status).toBe(409);
    expect(String((await jsonOf(r)).error)).toContain('終了');
    const state = await jsonOf(await call('GET', stateUrl()));
    expect(state.meta).toMatchObject({ closed: true, closeMessage: '終わります' });
  });
});

describe('more（compare の「別の案を見たい」）', () => {
  const more = (body: unknown, extra: Call = {}) =>
    call('POST', `/api/s/${UI}/more`, { body, headers: withOrigin, ...extra });

  it('依頼が round（kind: more）になり、state の meta に pendingMore が出る（リロードでも復元）。再送は同じ round', async () => {
    const r = await more({
      question: 'ui',
      count: 2,
      prompt: 'もっと明るい案',
      state: stateBody({ ui: { value: 'a', notes: { b: '暗い' } } }),
    });
    expect(r.status).toBe(200);
    expect(await jsonOf(r)).toEqual({ ok: true, round: 1 });
    const meta = JSON.parse(fs.readFileSync(path.join(root, '.oshiete', UI, 'meta.json'), 'utf8')).rounds;
    expect(meta).toEqual([
      {
        n: 1,
        kind: 'more',
        question: 'ui',
        count: 2,
        prompt: 'もっと明るい案',
        submittedAt: expect.any(String),
        appliedAt: null,
      },
    ]);
    const state = await jsonOf(await call('GET', stateUrl(UI)));
    expect(state.meta).toMatchObject({
      waiting: false,
      pendingRound: null,
      pendingMore: { question: 'ui', count: 2 },
      notice: null,
    });
    expect((state.state as { answers: { ui: { notes: unknown } } }).answers.ui.notes).toEqual({ b: '暗い' }); // 依頼と一緒に送った回答が、保存される
    expect(await jsonOf(await more({ question: 'ui', count: 3 }))).toEqual({ ok: true, round: 1 });
  });

  it('数が 1〜3 でない・知らない質問・compare でない質問は 400。終了後は 409', async () => {
    expect((await more({ question: 'ui', count: 0 })).status).toBe(400);
    expect((await more({ question: 'ui', count: 4 })).status).toBe(400);
    expect((await more({ count: 1 })).status).toBe(400);
    const unknown = await more({ question: 'nope', count: 1 });
    expect(unknown.status).toBe(400);
    expect(String((await jsonOf(unknown)).error)).toContain('nope');
    expect(
      (await call('POST', `/api/s/${SESSION}/more`, { body: { question: 'tool', count: 1 }, headers: withOrigin }))
        .status,
    ).toBe(400);
    expect((await call('POST', `/api/s/${UI}/close`, { body: {}, headers: withOrigin })).status).toBe(200);
    expect((await more({ question: 'ui', count: 1 })).status).toBe(409);
    expect((await call('GET', `/api/s/${UI}/more`)).status).toBe(405);
  });
});

describe('SSE（events・notify）', () => {
  it('つながると retry を送り、切れれば購読を解く。ping が流れる', async () => {
    const s = await sse(`/api/s/${SESSION}/events`);
    expect(s.res.status).toBe(200);
    expect(s.res.headers.get('content-type')).toMatch(/text\/event-stream/);
    expect(s.res.headers.get('cache-control')).toBe('no-store');
    await s.next('retry');
    await s.next('comment'); // `: ping`
    expect(hub.size(sessionId(SESSION))).toBe(1);
    await open.pop()?.cancel();
    await waitUntil(() => hub.size(sessionId(SESSION)) === 0);
  });

  it('notify（合言葉のヘッダ）で、いまの定義と meta を survey として流す。closed も', async () => {
    const s = await sse(`/api/s/${SESSION}/events`);
    await s.next('retry');
    const r = await call('POST', `/api/s/${SESSION}/notify`, {
      cookie: null,
      headers: { 'x-oshiete-token': TOKEN },
      body: { events: ['survey'] },
    });
    expect(r.status).toBe(200);
    expect(await jsonOf(r)).toEqual({ ok: true, sent: 1 });
    const ev = (await s.next('survey')) as {
      survey: { sections: unknown[] };
      hash: string;
      meta: Record<string, unknown>;
    };
    expect(ev.hash).toBe(hashSurvey(demoSurvey()));
    expect(ev.meta).toMatchObject({ closed: false, round: 1, pendingMore: null, notice: null });
    expect(JSON.stringify(ev)).not.toContain('SECRET-');

    const closed = await call('POST', `/api/s/${SESSION}/close`, {
      body: { message: 'ご協力ありがとうございました' },
      headers: withOrigin,
    });
    expect(closed.status).toBe(200);
    expect(await s.next('closed')).toEqual({ message: 'ご協力ありがとうございました' });
    expect((await call('POST', `/api/s/${SESSION}/notify`, { body: { events: ['bogus'] } })).status).toBe(400);
    expect((await call('POST', `/api/s/${SESSION}/notify`, { cookie: null })).status).toBe(401);
  });

  it('events を指定しない notify は survey。購読者がいなければ sent: 0', async () => {
    expect(await jsonOf(await call('POST', `/api/s/${UI}/notify`, { body: {} }))).toEqual({ ok: true, sent: 0 });
  });
});

describe('AI からのメッセージ', () => {
  it('message だけの apply は、meta.messages（新しい順・最大 50）に載り、survey イベントで届く。定義は変わらない', async () => {
    const s = await sse(`/api/s/${SESSION}/events`);
    await s.next('retry');
    await call('POST', `/api/s/${SESSION}/submit`, { body: stateBody(someAnswers()), headers: withOrigin });
    const cur = repo.findById(SESSION as SessionId);
    if (!cur) throw new Error('ない');
    let session = cur;
    for (const body of ['ありがとうございます', '追加の質問は、ありません']) {
      const applied = session.apply(
        { message: body, ...(session.waiting ? { round: 1 } : {}) },
        new Date().toISOString(),
      );
      if (!applied.ok) throw new Error(JSON.stringify(applied.errors));
      session = applied.value.session;
    }
    repo.store(session);
    await call('POST', `/api/s/${SESSION}/notify`, { body: { events: ['survey'] } });
    const ev = (await s.next('survey')) as {
      hash: string;
      meta: { waiting: boolean; messages: { id: number; round: number; body: string }[] };
    };
    expect(ev.hash).toBe(cur.hash);
    expect(ev.meta.waiting).toBe(false);
    expect(ev.meta.messages.map((m) => [m.id, m.round, m.body])).toEqual([
      [2, 1, '追加の質問は、ありません'],
      [1, 1, 'ありがとうございます'],
    ]);
    const state = await jsonOf(await call('GET', stateUrl()));
    expect((state.meta as { messages: unknown[] }).messages).toHaveLength(2);
  });
});

describe('compare の apply 後の画面への知らせ', () => {
  it('addOptions を保存してから notify すると、新しい案を含む survey と、pendingMore なしの meta が届く', async () => {
    const s = await sse(`/api/s/${UI}/events`);
    await s.next('retry');
    await call('POST', `/api/s/${UI}/more`, { body: { question: 'ui', count: 1 }, headers: withOrigin });
    const cur = repo.findById(UI as SessionId);
    if (!cur) throw new Error('ない');
    const applied = cur.apply(
      { round: 1, addOptions: [{ question: 'ui', options: [designOption('c')] }] },
      new Date().toISOString(),
    );
    if (!applied.ok) throw new Error(JSON.stringify(applied.errors));
    repo.store(applied.value.session);
    await call('POST', `/api/s/${UI}/notify`, { body: { events: ['survey'] } });
    const ev = (await s.next('survey')) as {
      survey: { sections: { questions: { options: { id: string }[] }[] }[] };
      meta: Record<string, unknown>;
    };
    expect(ev.survey.sections[0]?.questions[0]?.options.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(ev.meta.pendingMore).toBeNull();
  });
});

/** 条件が成り立つまで、イベントループを回す（購読の解除は、切断の通知のあとに起きる） */
async function waitUntil(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((resolve) => setImmediate(resolve));
  expect(cond()).toBe(true);
}

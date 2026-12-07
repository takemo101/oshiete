// サーバーの画面のための、最小のモックサーバー（node:http）。本物のサーバー（Hono）の代わりに、画面の通信の部分だけを確かめる。
// AI モード（`startMockServer`）の契約は docs/design.md の「AI モード（サーバー）」：GET/PUT state・POST submit・POST more・GET events（SSE）・GET /vendor/mermaid.min.js。
// ホスト型（`startHostMockServer`）の契約は「ホスト型（Cloudflare Workers）」：GET /s/:id・GET/PUT state・POST submit（SSE はない）。
// 共同回答（`startRoomMockServer`）の契約は「共同回答（フェーズ 2）」：GET room・POST room/ops・POST room/focus・POST submit・GET room/events（SSE）。

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { hashSurvey, type PublicMeta, stripForCustomer } from '../../src/shared';
import { pageHtml } from './app-page';

export interface MockServer {
  readonly url: string;
  /** 画面が PUT した回答（サーバーが持つ状態） */
  readonly state: { answers: Record<string, unknown>; respondent: string; startedAt: string | null; finished: boolean };
  /** 画面が POST submit した本文（順に） */
  readonly submissions: Record<string, unknown>[];
  /** 画面が POST more（「別の案を見たい」）した本文（順に） */
  readonly moreRequests: Record<string, unknown>[];
  readonly meta: PublicMeta;
  readonly sseClients: () => number;
  /** AI が `apply` した：節を足す／メッセージを添える（SSE `survey`）。`answered` なら、待ちを解く */
  apply(reply: { append?: Record<string, unknown>[]; message?: string; answered?: boolean }): void;
  /** AI が `apply`（addOptions）した：compare の質問に案を足し、返事待ち（pendingMore）を外す（SSE `survey`）。`notice` は、相手向けの 1 文 */
  addOptions(question: string, options: Record<string, unknown>[], notice?: string): void;
  close(message: string): void;
  /** 動いているサーバーを、突然、止める（接続も切る） */
  kill(): Promise<void>;
}

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

export async function startMockServer(options: {
  outDir: string;
  survey: Record<string, unknown>;
  mermaidFile: string;
}): Promise<MockServer> {
  const session = String(options.survey.id);
  const api = `/api/s/${session}`;
  let survey: Record<string, unknown> = structuredClone(options.survey);
  const state: MockServer['state'] = { answers: {}, respondent: '', startedAt: null, finished: false };
  const meta: PublicMeta = {
    closed: false,
    closeMessage: '',
    round: 1,
    waiting: false,
    pendingRound: null,
    pendingMore: null,
    notice: null,
    messages: [],
  };
  const submissions: Record<string, unknown>[] = [];
  const moreRequests: Record<string, unknown>[] = [];
  const clients = new Set<ServerResponse>();
  const sockets = new Set<import('node:net').Socket>();

  const payload = () => ({ survey: stripForCustomer(survey), hash: hashSurvey(survey), meta });
  const broadcast = (event: string, data: unknown) => {
    for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === `/s/${session}`) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(pageHtml(options.outDir, survey, { live: { session, api } }));
    }
    if (req.method === 'GET' && url.pathname === '/vendor/mermaid.min.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(options.mermaidFile));
    }
    if (url.pathname === `${api}/state`) {
      if (req.method === 'GET') return send(res, 200, { ...payload(), state: { ...state, updatedAt: null } });
      if (req.method === 'PUT') {
        const body = JSON.parse(await readBody(req));
        state.answers = body.answers ?? {};
        state.respondent = body.respondent ?? '';
        state.startedAt = body.startedAt ?? null;
        state.finished = body.finished === true;
        return send(res, 200, { ok: true, updatedAt: new Date().toISOString() });
      }
    }
    if (req.method === 'POST' && url.pathname === `${api}/submit`) {
      if (meta.closed) return send(res, 409, { ok: false });
      const body = JSON.parse(await readBody(req));
      submissions.push(body);
      state.answers = body.answers ?? {};
      state.finished = body.finished === true;
      meta.waiting = true;
      meta.pendingRound = submissions.length;
      return send(res, 200, {
        ok: true,
        round: submissions.length,
        newIds: [],
        changedIds: Object.keys(state.answers),
        updatedAt: new Date().toISOString(),
      });
    }
    if (req.method === 'POST' && url.pathname === `${api}/more`) {
      if (meta.closed) return send(res, 409, { ok: false });
      const body = JSON.parse(await readBody(req));
      moreRequests.push(body);
      meta.pendingMore = { question: body.question, count: body.count };
      return send(res, 200, { ok: true, round: meta.round + moreRequests.length });
    }
    if (req.method === 'GET' && url.pathname === `${api}/events`) {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      });
      res.write(': ping\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    send(res, 404, { ok: false });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}/s/${session}`,
    state,
    submissions,
    moreRequests,
    meta,
    sseClients: () => clients.size,
    apply({ append, message, answered = true }) {
      if (append?.length) {
        meta.round += 1;
        const sections = (survey.sections as Record<string, unknown>[]).concat(
          append.map((s) => ({ ...s, round: meta.round })),
        );
        survey = { ...survey, sections };
      }
      if (message)
        meta.messages = [
          { id: meta.messages.length + 1, round: meta.round, at: new Date().toISOString(), body: message },
          ...meta.messages,
        ];
      if (answered) {
        meta.waiting = false;
        meta.pendingRound = null;
      }
      broadcast('survey', payload());
    },
    addOptions(question, options, notice) {
      const sections: { questions: Record<string, unknown>[] }[] = Array.isArray(survey.sections)
        ? survey.sections
        : [];
      const target = sections.flatMap((section) => section.questions).find((q) => q.id === question);
      if (!target || !Array.isArray(target.options)) throw new Error(`案を足せる質問がありません: ${question}`);
      target.options = [...target.options, ...options];
      meta.pendingMore = null;
      meta.notice = notice ?? null;
      broadcast('survey', payload());
    },
    close(message) {
      meta.closed = true;
      meta.closeMessage = message;
      meta.waiting = false;
      broadcast('closed', { message });
    },
    async kill() {
      for (const res of clients) res.end();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export const mermaidFileOf = (outDir: string): string => path.join(outDir, 'mermaid.min.js');

export interface HostMockServer {
  readonly url: string;
  /** サーバーが持つ、回答者 1 人ぶんの回答（`PUT state`・`POST submit` で上書き） */
  readonly state: { answers: Record<string, unknown>; respondent: string; startedAt: string | null; finished: boolean };
  /** 画面が POST submit した本文（順に） */
  readonly submissions: Record<string, unknown>[];
  /** 画面が `PUT state` した回数 */
  readonly puts: () => number;
  /** 画面が、サーバーへ送ってきた要求（メソッド・パス・`X-Requested-With`） */
  readonly requests: { method: string; path: string; requestedWith: string | undefined }[];
  /** 管理者が、公開を止めた（参照のみ）：`message` は、回答者に出す一言 */
  close(message: string): void;
  /** 管理者が、公開に戻した（`deadline` を変えられる） */
  open(deadline?: string | null): void;
  kill(): Promise<void>;
}

/** ホスト型（配布）のサーバーの代わり（1 人の回答者・1 つのアンケート）。共同回答は、`startRoomMockServer` */
export async function startHostMockServer(options: {
  outDir: string;
  survey: Record<string, unknown>;
  mermaidFile: string;
  deadline?: string | null;
  /** 招待（記名）のとき：`#oshiete-live` の `respondent`。なければ（匿名）書かない */
  respondent?: { kind: 'invite'; name: string } | { kind: 'anonymous' };
}): Promise<HostMockServer> {
  const session = String(options.survey.id);
  const api = `/api/s/${session}`;
  let deadline = options.deadline ?? null;
  let closed = false;
  let closeMessage = '';
  let submittedAt: string | null = null;
  let stored: HostMockServer['state'] | null = null;
  const state: HostMockServer['state'] = { answers: {}, respondent: '', startedAt: null, finished: false };
  const submissions: Record<string, unknown>[] = [];
  const requests: HostMockServer['requests'] = [];
  let puts = 0;
  const sockets = new Set<import('node:net').Socket>();

  const expired = () => deadline !== null && Date.parse(deadline) <= Date.now();
  const meta = () => ({
    closed: closed || expired(),
    closeMessage: closed ? closeMessage : '',
    mode: 'host',
    share: 'distribute',
    deadline,
    submitted: submittedAt !== null,
    submittedAt,
    expired: !closed && expired(),
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    requests.push({
      method: req.method ?? '',
      path: url.pathname,
      requestedWith: req.headers['x-requested-with']?.toString(),
    });
    if (req.method === 'GET' && url.pathname === `/s/${session}`) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(
        pageHtml(options.outDir, options.survey, {
          live: {
            session,
            api,
            mode: 'host',
            share: 'distribute',
            deadline,
            ...(options.respondent ? { respondent: options.respondent } : {}),
          },
        }),
      );
    }
    if (req.method === 'GET' && url.pathname === '/vendor/mermaid.min.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(options.mermaidFile));
    }
    if (url.pathname === `${api}/state` && req.method === 'GET') {
      return send(res, 200, {
        survey: stripForCustomer(options.survey),
        hash: hashSurvey(options.survey),
        state: stored ? { ...stored, updatedAt: null } : null,
        meta: meta(),
      });
    }
    const writing = req.method === 'PUT' && url.pathname === `${api}/state`;
    const submitting = req.method === 'POST' && url.pathname === `${api}/submit`;
    if (writing || submitting) {
      // 本物のサーバーと同じ：`/api/` の書き込みは、`X-Requested-With: oshiete` が必須。閉じていれば、409
      if (req.headers['x-requested-with'] !== 'oshiete') return send(res, 403, { ok: false });
      const body = JSON.parse(await readBody(req));
      if (meta().closed) return send(res, 409, { ok: false, error: 'closed', errors: [] });
      state.answers = body.answers ?? {};
      state.respondent = body.respondent ?? '';
      state.startedAt = body.startedAt ?? null;
      state.finished = body.finished === true;
      stored = { ...state };
      const at = new Date().toISOString();
      if (writing) {
        puts += 1;
        return send(res, 200, { ok: true, updatedAt: at });
      }
      submissions.push(body);
      submittedAt = at;
      return send(res, 200, { ok: true, submittedAt: at });
    }
    send(res, 404, { ok: false });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}/s/${session}`,
    state,
    submissions,
    puts: () => puts,
    requests,
    close(message) {
      closed = true;
      closeMessage = message;
    },
    open(next) {
      closed = false;
      closeMessage = '';
      if (next !== undefined) deadline = next;
    },
    async kill() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

// ---------- 共同回答（`share:"collaborate"`） ----------

interface RoomEntry {
  readonly id: string;
  readonly type: string;
  readonly [key: string]: unknown;
}
interface RoomAnswer {
  readonly entry: RoomEntry;
  readonly by: string;
  readonly byPid: string;
  readonly at: string;
  readonly rev: number;
}
interface RoomPerson {
  name: string;
  focus: string | null;
}

export interface RoomMockServer {
  readonly url: string;
  /** サーバーの部屋が持つ回答（質問 id → 回答ファイルの 1 件） */
  readonly answers: () => Record<string, RoomEntry>;
  /** 画面が POST した `room/ops`（順に） */
  readonly ops: {
    readonly pid: string;
    readonly name: string;
    readonly qids: string[];
    readonly focus: string | null;
  }[];
  /** 画面が POST submit した本文（順に） */
  readonly submissions: { readonly pid: string; readonly name: string }[];
  /** 画面が、サーバーへ送ってきた要求 */
  readonly requests: { method: string; path: string; requestedWith: string | undefined }[];
  readonly sseClients: () => number;
  /** 管理者が、公開を止めた（SSE `closed`） */
  close(message: string): void;
  /** つながらなくする：SSE を切って、新しい接続を断り、書き込みも 503 にする。`false` で、戻す */
  offline(down: boolean): void;
  kill(): Promise<void>;
}

const PERSON_LIMIT_MS = 30_000;

/** 共同回答のサーバーの代わり（1 つの部屋）。契約は docs/design.md の「共同回答（フェーズ 2）」。Cookie の `pid` で、参加者を区別する */
export async function startRoomMockServer(options: {
  outDir: string;
  survey: Record<string, unknown>;
  mermaidFile: string;
}): Promise<RoomMockServer> {
  const session = String(options.survey.id);
  const api = `/api/s/${session}`;
  const questions = new Map<string, string>(
    (options.survey.sections as { questions: { id: string; type: string }[] }[])
      .flatMap((s) => s.questions)
      .map((q) => [q.id, q.type]),
  );
  let rev = 0;
  let closed: { message: string } | null = null;
  let down = false;
  let submittedAt: string | null = null;
  let submittedBy: string | null = null;
  const answers = new Map<string, RoomAnswer>();
  const people = new Map<string, RoomPerson & { lastSeen: number }>();
  const opsLog: RoomMockServer['ops'] = [];
  const submissions: RoomMockServer['submissions'] = [];
  const requests: RoomMockServer['requests'] = [];
  const clients = new Set<{ res: ServerResponse; pid: string }>();
  const sockets = new Set<import('node:net').Socket>();

  const pidOf = (req: IncomingMessage): string | undefined =>
    /(?:^|;\s*)pid=([0-9a-f]+)/.exec(req.headers.cookie ?? '')?.[1];
  const short = (pid: string): string => pid.slice(0, 8);
  const participants = () =>
    [...people.entries()]
      .filter(([, p]) => Date.now() - p.lastSeen < PERSON_LIMIT_MS)
      .map(([pid, p]) => ({
        pid: short(pid),
        name: p.name,
        focus: p.focus,
        lastSeen: new Date(p.lastSeen).toISOString(),
      }));
  const snapshot = (pid: string) => ({
    rev,
    answers: Object.fromEntries([...answers].map(([qid, a]) => [qid, a])),
    participants: participants(),
    startedAt: null,
    updatedAt: null,
    submittedAt,
    submittedBy,
    you: short(pid),
  });
  const meta = () => ({
    closed: closed !== null,
    closeMessage: closed?.message ?? '',
    mode: 'host',
    share: 'collaborate',
    deadline: null,
    submitted: submittedAt !== null,
    submittedAt,
    expired: false,
  });
  const broadcast = (event: string, data: unknown, withId = false) => {
    for (const { res } of clients)
      res.write(`${withId ? `id: ${rev}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const touch = (pid: string, name: unknown, focus: string | null | undefined) => {
    const person = people.get(pid) ?? { name: '匿名', focus: null, lastSeen: 0 };
    if (typeof name === 'string' && name !== '') person.name = name;
    if (focus !== undefined) person.focus = focus;
    person.lastSeen = Date.now();
    people.set(pid, person);
    return person;
  };
  const dropClients = () => {
    for (const { res } of clients) res.destroy();
    clients.clear();
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    requests.push({
      method: req.method ?? '',
      path: url.pathname,
      requestedWith: req.headers['x-requested-with']?.toString(),
    });
    if (req.method === 'GET' && url.pathname === `/s/${session}`) {
      const pid = pidOf(req) ?? randomBytes(16).toString('hex');
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'set-cookie': `pid=${pid}; Path=/; SameSite=Lax`,
      });
      return res.end(
        pageHtml(options.outDir, options.survey, {
          live: { session, api, mode: 'host', share: 'collaborate', deadline: null },
        }),
      );
    }
    if (req.method === 'GET' && url.pathname === '/vendor/mermaid.min.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(options.mermaidFile));
    }
    const pid = pidOf(req);
    if (!url.pathname.startsWith(`${api}/`) || pid === undefined) return send(res, 404, { ok: false });
    if (down) return send(res, 503, { ok: false });

    if (req.method === 'GET' && url.pathname === `${api}/room`) {
      return send(res, 200, {
        survey: stripForCustomer(options.survey),
        hash: hashSurvey(options.survey),
        room: snapshot(pid),
        you: short(pid),
        meta: meta(),
      });
    }
    if (req.method === 'GET' && url.pathname === `${api}/room/events`) {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      });
      res.write('retry: 300\n\n');
      res.write(`id: ${rev}\nevent: snapshot\ndata: ${JSON.stringify(snapshot(pid))}\n\n`);
      const client = { res, pid };
      clients.add(client);
      req.on('close', () => clients.delete(client));
      return;
    }
    if (req.method === 'POST') {
      // 本物のサーバーと同じ：`/api/` の書き込みは、`X-Requested-With: oshiete` が必須。閉じていれば、409
      if (req.headers['x-requested-with'] !== 'oshiete') return send(res, 403, { ok: false });
      const body = JSON.parse(await readBody(req));
      if (closed) return send(res, 409, { kind: 'closed' });
      if (url.pathname === `${api}/room/ops`) {
        const person = touch(pid, body.name, body.focus ?? null);
        const applied: string[] = [];
        const rejected: { qid: string; reason: string }[] = [];
        const changes: unknown[] = [];
        rev += 1;
        const at = new Date().toISOString();
        for (const op of body.ops ?? []) {
          const type = questions.get(op.qid);
          if (type === undefined || (op.entry !== null && op.entry?.type !== type)) {
            rejected.push({ qid: op.qid, reason: 'invalid' });
            continue;
          }
          if (op.entry === null) answers.delete(op.qid);
          else answers.set(op.qid, { entry: op.entry, by: person.name, byPid: short(pid), at, rev });
          applied.push(op.qid);
          changes.push({ qid: op.qid, entry: op.entry, by: person.name, byPid: short(pid), at });
        }
        opsLog.push({ pid: short(pid), name: person.name, qids: applied, focus: body.focus ?? null });
        broadcast('change', { kind: 'change', rev, changes, participants: participants() }, true);
        return send(res, 200, { ok: true, rev, applied, rejected });
      }
      if (url.pathname === `${api}/room/focus`) {
        touch(pid, body.name, body.qid ?? null);
        broadcast('presence', { kind: 'presence', participants: participants() });
        res.writeHead(204);
        return res.end();
      }
      if (url.pathname === `${api}/submit`) {
        const person = touch(pid, body.name, undefined);
        submittedAt = new Date().toISOString();
        submittedBy = person.name;
        submissions.push({ pid: short(pid), name: person.name });
        broadcast('submitted', { kind: 'submitted', by: person.name, byPid: short(pid), submittedAt });
        return send(res, 200, { ok: true, submittedAt });
      }
    }
    send(res, 404, { ok: false });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}/s/${session}`,
    answers: () => Object.fromEntries([...answers].map(([qid, a]) => [qid, a.entry])),
    ops: opsLog,
    submissions,
    requests,
    sseClients: () => clients.size,
    close(message) {
      closed = { message };
      broadcast('closed', { kind: 'closed', message });
      for (const { res } of clients) res.end(); // 本物と同じ：`closed` を送ったあと、ストリームを終える
      clients.clear();
    },
    offline(next) {
      down = next;
      if (next) dropClients();
    },
    async kill() {
      dropClients();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

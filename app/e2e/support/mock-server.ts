// サーバーの画面のための、最小のモックサーバー（node:http）。本物のサーバー（Hono）の代わりに、画面の通信の部分だけを確かめる。
// AI モード（`startMockServer`）の契約は docs/design.md の「AI モード（サーバー）」：GET/PUT state・POST submit・POST more・GET events（SSE）・GET /vendor/mermaid.min.js。
// ホスト型（`startHostMockServer`）の契約は「ホスト型（Cloudflare Workers）」：GET /s/:id・GET/PUT state・POST submit（SSE はない）。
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

/** ホスト型のサーバーの代わり（1 人の回答者・1 つのアンケート）。`share:"collaborate"` でも、画面を返す（画面の側の案内を確かめる） */
export async function startHostMockServer(options: {
  outDir: string;
  survey: Record<string, unknown>;
  mermaidFile: string;
  share?: 'distribute' | 'collaborate';
  deadline?: string | null;
}): Promise<HostMockServer> {
  const session = String(options.survey.id);
  const api = `/api/s/${session}`;
  const share = options.share ?? 'distribute';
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
    share,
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
        pageHtml(options.outDir, options.survey, { live: { session, api, mode: 'host', share, deadline } }),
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

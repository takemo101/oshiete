// ホスト型 CLI のテスト用の偽物：管理者 API（メモリ内）・wrangler（子プロセス）・環境変数・手元のホスト。実際の Cloudflare・ネットワークに触らない。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  DevOptions,
  DevServer,
  HostEnv,
  ProcessOutcome,
  ProcessRequest,
  ProcessRunner,
} from '../../src/cli/commands/host/env';
import { type AnswersDoc, renderOfflineHtml } from '../../src/shared';
import { FAKE_TEMPLATE } from './public-dir';

export const ADMIN_USER = 'admin';
export const ADMIN_PASSWORD = 'correct horse battery staple';
/** Access のサービストークン（偽物） */
export const ACCESS_CLIENT_ID = 'f00dfeed1234.access';
export const ACCESS_CLIENT_SECRET = 'cf-secret-0123456789abcdef-zzz';

/** ROOM を持たない、古い版の wrangler.jsonc（利用者の項目・コメントつき） */
export const OLD_WRANGLER = `// 自分のメモ
{
  "name": "my-proj",
  "main": "worker.js",
  "vars": { "MINE": "keep" }, // 利用者の項目
  "d1_databases": [
    { "binding": "DB", "database_name": "my-proj-db", "database_id": "already-set" },
  ],
}
`;

export const WRANGLER_TEMPLATE = `// Oshiete host
{
  "name": "__WORKER_NAME__",
  "main": "worker.js",
  "compatibility_date": "2026-01-01",
  "assets": { "directory": "public", "binding": "ASSETS" },
  "durable_objects": { "bindings": [{ "name": "ROOM", "class_name": "RoomDurableObject" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["RoomDurableObject"] }],
  "d1_databases": [
    { "binding": "DB", "database_name": "__WORKER_NAME__-db", "database_id": "" },
  ],
}
`;

/** `skills/oshiete/host/` と同じ形の、偽の部品 */
export function makeHostTemplate(dir: string): string {
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'worker.js'), '// worker\n');
  fs.writeFileSync(path.join(dir, 'schema.sql'), 'CREATE TABLE IF NOT EXISTS surveys (id TEXT);\n');
  fs.writeFileSync(path.join(dir, 'wrangler.template.jsonc'), WRANGLER_TEMPLATE);
  for (const f of ['app.html', 'admin.html', 'admin.js', 'mermaid.min.js'])
    fs.writeFileSync(path.join(dir, 'public', f), `/* ${f} */\n`);
  return dir;
}

export interface FakeResponseRow {
  readonly rid: string;
  readonly status: 'submitted' | 'partial';
  readonly doc: AnswersDoc;
}

interface FakeSurvey {
  id: string;
  share: 'distribute' | 'collaborate';
  definition: unknown;
  hash: string;
  status: 'open' | 'closed' | 'hidden';
  deadline: string | null;
  password: string | null;
  responses: FakeResponseRow[];
}

export interface SeenRequest {
  readonly method: string;
  readonly url: string;
  readonly path: string;
  readonly query: Record<string, string>;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const failBody = (status: number, error: string): Response => json(status, { ok: false, error, errors: [error] });

/** 管理者 API（design.md の「経路」）の、メモリ内の偽物 */
export class FakeHostApi {
  readonly requests: SeenRequest[] = [];
  readonly surveys = new Map<string, FakeSurvey>();
  /** 次の応答を、これに差し替える（1 回だけ）。ネットワークの失敗は `Error` */
  override: ((req: SeenRequest) => Response | Error | undefined) | undefined;
  now = Date.parse('2026-12-06T00:00:00Z');
  /** basic：Basic ヘッダー／access：Access のサービストークンのヘッダー（Basic は、受け付けない） */
  auth: 'basic' | 'access' = 'basic';
  generatedPassword = 'gen-Zx81qK';

  constructor(
    readonly user = ADMIN_USER,
    readonly password = ADMIN_PASSWORD,
  ) {}

  addResponses(id: string, rows: readonly FakeResponseRow[]): void {
    const s = this.surveys.get(id);
    if (!s) throw new Error(`偽のホストに ${id} がありません`);
    s.responses.push(...rows);
  }

  readonly fetch: typeof globalThis.fetch = async (input, init) => {
    const u = new URL(String(input));
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
    const body = typeof init?.body === 'string' && init.body !== '' ? JSON.parse(init.body) : undefined;
    const req: SeenRequest = {
      method: init?.method ?? 'GET',
      url: u.toString(),
      path: u.pathname,
      query: Object.fromEntries(u.searchParams),
      headers,
      body,
    };
    this.requests.push(req);
    const forced = this.override?.(req);
    if (forced) {
      this.override = undefined;
      if (forced instanceof Error) throw forced;
      return forced;
    }
    return this.route(req, u.origin);
  };

  private authorized(req: SeenRequest): boolean {
    if (this.auth === 'access')
      return (
        req.headers['cf-access-client-id'] === ACCESS_CLIENT_ID &&
        req.headers['cf-access-client-secret'] === ACCESS_CLIENT_SECRET &&
        req.headers.authorization === undefined
      );
    const want = `Basic ${Buffer.from(`${this.user}:${this.password}`, 'utf8').toString('base64')}`;
    return req.headers.authorization === want;
  }

  private summary(s: FakeSurvey): unknown {
    const expired = s.status === 'open' && s.deadline !== null && Date.parse(s.deadline) <= this.now;
    const submitted = s.responses.filter((r) => r.status === 'submitted').length;
    return {
      id: s.id,
      title: String((s.definition as { title?: unknown }).title ?? ''),
      share: s.share,
      status: s.status,
      effectiveStatus: s.status === 'hidden' ? 'hidden' : s.status === 'closed' || expired ? 'closed' : 'open',
      expired,
      deadline: s.deadline,
      hasPassword: s.password !== null,
      hash: s.hash,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      respondents: { total: s.responses.length, submitted, partial: s.responses.length - submitted },
    };
  }

  private change(s: FakeSurvey): Response {
    const sum = this.summary(s) as { effectiveStatus: string };
    return json(200, { ok: true, status: s.status, effectiveStatus: sum.effectiveStatus, deadline: s.deadline });
  }

  private route(req: SeenRequest, origin: string): Response {
    if (!this.authorized(req)) return new Response('unauthorized', { status: 401 });
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'oshiete') return failBody(403, 'csrf');
    if (req.method === 'GET' && req.path === '/api/admin/surveys')
      return json(
        200,
        [...this.surveys.values()].map((s) => this.summary(s)),
      );
    const m = /^\/api\/admin\/surveys\/([^/]+)(?:\/(.+))?$/.exec(req.path);
    if (!m?.[1]) return failBody(404, 'not found');
    const id = decodeURIComponent(m[1]);
    const action = m[2];
    const s = this.surveys.get(id);
    const b = (req.body ?? {}) as Record<string, unknown>;

    if (req.method === 'PUT' && action === undefined) return this.put(id, s, b, req, origin);
    if (!s) return failBody(404, 'アンケートがありません');
    if (req.method === 'GET' && action === 'responses')
      return json(200, {
        survey: s.definition,
        hash: s.hash,
        share: s.share,
        responses: s.responses.map((r) => ({
          rid: r.rid,
          status: r.status,
          updatedAt: '2026-12-03T00:00:00.000Z',
          submittedAt: r.status === 'submitted' ? '2026-12-03T00:00:00.000Z' : null,
          doc: r.doc,
        })),
      });
    if (req.method === 'GET' && action === 'definition')
      return new Response(`${JSON.stringify(s.definition, null, 2)}\n`, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': `attachment; filename="${id}.survey.json"`,
        },
      });
    if (req.method === 'GET' && action === 'html')
      return new Response(
        renderOfflineHtml({
          template: FAKE_TEMPLATE,
          survey: s.definition,
          hash: s.hash,
          built: '2026-12-06T00:00:00Z',
        }),
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      );
    if (req.method === 'GET' && action === 'table.csv')
      return new Response(`rid,status\n${s.responses.map((r) => `${r.rid},${r.status}`).join('\n')}\n`, {
        status: 200,
        headers: { 'content-type': 'text/csv' },
      });
    if (req.method === 'POST' && action === 'password') {
      if (typeof b.password === 'string') s.password = b.password;
      else if (b.noPassword === true) s.password = null;
      else {
        s.password = this.generatedPassword;
        return json(200, { ok: true, password: this.generatedPassword });
      }
      return json(200, { ok: true });
    }
    if (req.method === 'POST' && action === 'close') {
      s.status = 'closed';
      return this.change(s);
    }
    if (req.method === 'POST' && action === 'hide') {
      s.status = 'hidden';
      return this.change(s);
    }
    if (req.method === 'POST' && action === 'open') {
      s.status = 'open';
      if ('deadline' in b) s.deadline = typeof b.deadline === 'string' ? b.deadline : null;
      return this.change(s);
    }
    return failBody(404, 'not found');
  }

  private put(
    id: string,
    existing: FakeSurvey | undefined,
    b: Record<string, unknown>,
    req: SeenRequest,
    origin: string,
  ): Response {
    const hash = crypto.createHash('sha256').update(JSON.stringify(b.survey)).digest('hex').slice(0, 16);
    const share = b.share === 'collaborate' ? 'collaborate' : 'distribute';
    if (existing && existing.share !== share) return failBody(409, 'share は、作ったあと変えられません');
    if (existing && existing.responses.length > 0 && existing.hash !== hash && req.query.force !== '1')
      return failBody(409, '回答のある定義が、変わります');
    let password: string | undefined;
    const s: FakeSurvey = existing ?? {
      id,
      share,
      definition: undefined,
      hash,
      status: 'open',
      deadline: null,
      password: null,
      responses: [],
    };
    s.definition = b.survey;
    s.hash = hash;
    if (typeof b.deadline === 'string') s.deadline = b.deadline;
    if (typeof b.password === 'string') s.password = b.password;
    else if (b.noPassword === true) s.password = null;
    else if (!existing) {
      s.password = this.generatedPassword;
      password = this.generatedPassword;
    }
    this.surveys.set(id, s);
    return json(200, {
      ok: true,
      url: `${origin}/s/${id}`,
      hash,
      created: existing === undefined,
      ...(password === undefined ? {} : { password }),
    });
  }
}

/** 偽の wrangler：コマンドを記録し、本物に似た出力を返す。`script` で、コマンドごとに差し替えられる */
export class FakeProcessRunner implements ProcessRunner {
  readonly calls: ProcessRequest[] = [];
  databaseId = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';
  workersUrl = 'https://my-proj.example-sub.workers.dev';
  script: ((req: ProcessRequest) => ProcessOutcome | undefined) | undefined;

  async run(req: ProcessRequest): Promise<ProcessOutcome> {
    this.calls.push(req);
    const scripted = this.script?.(req);
    if (scripted) return scripted;
    const sub = req.args.slice(2, 4).join(' ');
    if (sub === 'd1 create')
      return {
        code: 0,
        stdout: `✅ Successfully created DB 'x'\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "x"\ndatabase_id = "${this.databaseId}"\n`,
        stderr: '',
      };
    if (req.args[2] === 'deploy')
      return { code: 0, stdout: `Uploaded my-proj\nDeployed my-proj triggers\n  ${this.workersUrl}\n`, stderr: '' };
    return { code: 0, stdout: 'ok\n', stderr: '' };
  }
}

export interface FakeHost {
  readonly env: HostEnv;
  readonly api: FakeHostApi;
  readonly runner: FakeProcessRunner;
  /** 環境変数（テストが書き換える） */
  readonly vars: Record<string, string | undefined>;
  /** `startDev` に渡された設定と、閉じた回数 */
  readonly dev: { started: DevOptions[]; closed: number };
  /** Ctrl-C を送る */
  interrupt(): void;
}

export function fakeHost(templateDir: string): FakeHost {
  const api = new FakeHostApi();
  const runner = new FakeProcessRunner();
  const vars: Record<string, string | undefined> = { OSHIETE_HOST_PASSWORD: ADMIN_PASSWORD };
  const dev = { started: [] as DevOptions[], closed: 0 };
  const interrupted = Promise.withResolvers<void>();
  const env: HostEnv = {
    templateDir,
    fetch: api.fetch,
    runner,
    env: (name) => vars[name],
    randomHex: (bytes) => 'ab'.repeat(bytes),
    startDev: async (opts): Promise<DevServer> => {
      dev.started.push(opts);
      return {
        url: `http://127.0.0.1:${opts.port}`,
        close: async () => {
          dev.closed++;
        },
      };
    },
    interrupted: () => interrupted.promise,
  };
  return { env, api, runner, vars, dev, interrupt: () => interrupted.resolve() };
}

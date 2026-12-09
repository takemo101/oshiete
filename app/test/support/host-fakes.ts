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
import { type AnswersDoc, asSurveyJson, hashSurvey, parseAnswersFile, renderOfflineHtml } from '../../src/shared';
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

/** 偽のホストが持つ API キー（`secret` は、作った応答だけが返す） */
export interface FakeKey {
  id: string;
  name: string;
  secret: string;
  scope: 'full' | 'read';
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

export interface FakeResponseRow {
  readonly rid: string;
  /** 招待のアンケートだけ：招待者の名前（記名） */
  readonly name?: string;
  readonly status: 'submitted' | 'partial';
  readonly doc: AnswersDoc;
}

/** 偽のホストが持つ招待者（`token` は、URL の秘密：応答は、発行・再発行のときだけ返す） */
export interface FakeInvite {
  id: string;
  name: string;
  token: string;
  createdAt: string;
  expiresAt: string | null;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  openCount: number;
  submittedAt: string | null;
  revokedAt: string | null;
}

interface FakeSurvey {
  id: string;
  access: 'password' | 'invite';
  invites: FakeInvite[];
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
/** 招待まわりのエラー本文：`{ok:false, kind, error, message, errors, names?}` */
const inviteError = (status: number, kind: string, text: string, names?: string[]): Response =>
  json(status, { ok: false, kind, error: text, message: text, errors: [text], ...(names ? { names } : {}) });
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
    const counts: Record<string, number> = {
      unopened: 0,
      opened: 0,
      answering: 0,
      submitted: 0,
      revoked: 0,
      expired: 0,
    };
    for (const i of s.invites) counts[this.inviteStatus(i)] = (counts[this.inviteStatus(i)] ?? 0) + 1;
    return {
      id: s.id,
      access: s.access,
      ...(s.access === 'invite' ? { invites: { total: s.invites.length, ...counts } } : {}),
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

  inviteStatus(i: FakeInvite): string {
    if (i.revokedAt) return 'revoked';
    if (i.submittedAt) return 'submitted';
    if (i.expiresAt !== null && Date.parse(i.expiresAt) <= this.now) return 'expired';
    if (i.firstOpenedAt) return 'opened';
    return 'unopened';
  }

  /** 偽のホストの招待者（テストが、状態を作る） */
  invitesOf(id: string): FakeInvite[] {
    const s = this.surveys.get(id);
    if (!s) throw new Error(`偽のホストに ${id} がありません`);
    return s.invites;
  }

  readonly keys: FakeKey[] = [];
  private nextKeyId = 1;
  private nextInviteId = 1;

  private invitesRoute(
    s: FakeSurvey,
    req: SeenRequest,
    origin: string,
    rest: string | undefined,
    b: Record<string, unknown>,
  ): Response {
    if (s.access !== 'invite') return inviteError(409, 'not-invite-survey', '招待のアンケートではありません');
    const url = (i: FakeInvite): string => `${origin}/s/${s.id}/i/${i.token}`;
    if (rest === undefined && req.method === 'GET')
      return json(200, {
        invites: s.invites.map((i) => ({
          id: i.id,
          name: i.name,
          status: this.inviteStatus(i),
          createdAt: i.createdAt,
          expiresAt: i.expiresAt,
          firstOpenedAt: i.firstOpenedAt,
          lastOpenedAt: i.lastOpenedAt,
          openCount: i.openCount,
          submittedAt: i.submittedAt,
          revokedAt: i.revokedAt,
        })),
      });
    if (rest === undefined && req.method === 'POST') {
      const names = Array.isArray(b.names) ? b.names.map(String) : [];
      const bad = names.filter((n) => n.trim() === '' || [...n].length > 60 || /\p{Cc}/u.test(n));
      if (bad.length > 0) return inviteError(400, 'invalid-name', '名前が、使えません', bad);
      const dup = names.filter((n, k) => names.indexOf(n) !== k || s.invites.some((i) => i.name === n));
      if (dup.length > 0) return inviteError(409, 'duplicate-name', '名前が、重複しています', dup);
      const made = names.map((name): FakeInvite => {
        const n = this.nextInviteId++;
        return {
          id: `inv_${String(n).padStart(4, '0')}`,
          name,
          token: `TOKEN${crypto.randomBytes(16).toString('hex')}`,
          createdAt: '2026-12-07T00:00:00.000Z',
          expiresAt: typeof b.expiresAt === 'string' ? b.expiresAt : null,
          firstOpenedAt: null,
          lastOpenedAt: null,
          openCount: 0,
          submittedAt: null,
          revokedAt: null,
        };
      });
      s.invites.push(...made);
      return json(201, { invites: made.map((i) => ({ id: i.id, name: i.name, url: url(i), expiresAt: i.expiresAt })) });
    }
    const m = /^([^/]+)(?:\/(reissue|revoke))?$/.exec(rest ?? '');
    const invite = s.invites.find((i) => i.id === m?.[1]);
    if (!invite) return inviteError(404, 'invite-not-found', '招待者が見つかりません');
    if (req.method === 'POST' && m?.[2] === 'reissue') {
      invite.token = `TOKEN${crypto.randomBytes(16).toString('hex')}`;
      invite.revokedAt = null;
      invite.firstOpenedAt = null;
      invite.lastOpenedAt = null;
      invite.openCount = 0;
      return json(200, { id: invite.id, name: invite.name, url: url(invite) });
    }
    if (req.method === 'POST' && m?.[2] === 'revoke') {
      invite.revokedAt = '2026-12-07T01:00:00.000Z';
      return json(200, { ok: true });
    }
    if (req.method === 'PATCH') {
      if (typeof b.name === 'string') {
        if (s.invites.some((i) => i.name === b.name && i !== invite))
          return inviteError(409, 'duplicate-name', '名前が、重複しています', [String(b.name)]);
        invite.name = b.name;
      }
      if ('expiresAt' in b) invite.expiresAt = typeof b.expiresAt === 'string' ? b.expiresAt : null;
      return json(200, { ok: true });
    }
    if (req.method === 'DELETE') {
      s.invites = s.invites.filter((i) => i !== invite);
      return json(200, { ok: true });
    }
    return failBody(404, 'not found');
  }

  private keysRoute(req: SeenRequest, id: string | undefined, b: Record<string, unknown>): Response {
    const view = (k: FakeKey): Record<string, unknown> => ({
      id: k.id,
      name: k.name,
      prefix: k.secret.slice(0, 10),
      scope: k.scope,
      createdAt: k.createdAt,
      expiresAt: k.expiresAt,
    });
    if (id === undefined && req.method === 'GET')
      return json(200, {
        keys: this.keys.map((k) => ({
          ...view(k),
          lastUsedAt: k.lastUsedAt,
          status: k.expiresAt !== null && Date.parse(k.expiresAt) <= this.now ? 'expired' : 'active',
        })),
      });
    if (id === undefined && req.method === 'POST') {
      if (typeof b.name !== 'string' || b.name.trim() === '')
        return inviteError(400, 'invalid-key', '名前が、使えません');
      if (typeof b.expiresAt === 'string' && Date.parse(b.expiresAt) <= this.now)
        return inviteError(400, 'invalid-key', '期限は、未来の時刻にしてください');
      if (this.keys.length >= 50) return inviteError(409, 'key-limit', 'キーが、上限に達しています');
      const n = this.nextKeyId++;
      const key: FakeKey = {
        id: `key_${String(n).padStart(4, '0')}`,
        name: b.name,
        secret: `osk_${crypto.randomBytes(32).toString('base64url')}`,
        scope: b.scope === 'read' ? 'read' : 'full',
        createdAt: '2026-12-07T00:00:00.000Z',
        expiresAt: typeof b.expiresAt === 'string' ? b.expiresAt : null,
        lastUsedAt: null,
      };
      this.keys.push(key);
      return json(201, { key: view(key), secret: key.secret });
    }
    if (id !== undefined && req.method === 'DELETE') {
      const at = this.keys.findIndex((k) => k.id === id);
      if (at < 0) return inviteError(404, 'key-not-found', 'キーが見つかりません');
      this.keys.splice(at, 1);
      return json(200, { ok: true });
    }
    return failBody(404, 'not found');
  }

  /** 取り込み済みの回答（`imp_` + 本文の SHA-256：同じ本文は、重複） */
  private importedPids = new Set<string>();
  /** 偽のホストが、取り込みの要求で受けた、ファイルの名前（要求ごと） */
  readonly importBatches: string[][] = [];

  private importRoute(s: FakeSurvey, b: Record<string, unknown>): Response {
    if (s.share !== 'distribute' || s.access !== 'password')
      return inviteError(409, 'import-unsupported', 'このアンケートには、回答ファイルを取り込めません');
    const files = Array.isArray(b.files) ? (b.files as { name: string; text: string }[]) : [];
    if (files.length > 200 || files.some((f) => Buffer.byteLength(f.text) > 1024 * 1024))
      return inviteError(400, 'import-limit', '上限を超えています');
    this.importBatches.push(files.map((f) => f.name));
    const dryRun = b.dryRun === true;
    const report = {
      ok: true,
      dryRun,
      imported: 0,
      duplicates: 0,
      skipped: [] as { name: string; reason: string }[],
      warnings: [] as { name: string; message: string }[],
      files: [] as Record<string, unknown>[],
    };
    for (const f of files) {
      const parsed = parseAnswersFile(f.text);
      if (!parsed.ok) {
        report.skipped.push({ name: f.name, reason: parsed.errors.join('、') });
        report.files.push({ name: f.name, status: 'skipped' });
        continue;
      }
      if (parsed.value.survey.id !== s.id) {
        report.skipped.push({ name: f.name, reason: '別のアンケートの回答ファイルです' });
        report.files.push({ name: f.name, status: 'skipped' });
        continue;
      }
      const pid = `imp_${crypto.createHash('sha256').update(f.text).digest('hex').slice(0, 32)}`;
      const answered = parsed.value.progress.answered;
      if (this.importedPids.has(pid)) {
        report.duplicates++;
        report.files.push({ name: f.name, status: 'duplicate', answered });
        continue;
      }
      report.imported++;
      report.files.push({ name: f.name, status: 'imported', answered });
      const current = asSurveyJson(s.definition);
      if (current && parsed.value.survey.hash !== undefined && parsed.value.survey.hash !== hashSurvey(current))
        report.warnings.push({ name: f.name, message: 'アンケートの内容が、回答のあとで変わっています' });
      if (!dryRun) {
        this.importedPids.add(pid);
        s.responses.push({
          rid: pid.slice(0, 12),
          status: parsed.value.status === 'complete' ? 'submitted' : 'partial',
          doc: parsed.value,
        });
      }
    }
    return json(200, report);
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
    const k = /^\/api\/admin\/keys(?:\/([^/]+))?$/.exec(req.path);
    if (k) return this.keysRoute(req, k[1], (req.body ?? {}) as Record<string, unknown>);
    const m = /^\/api\/admin\/surveys\/([^/]+)(?:\/(.+))?$/.exec(req.path);
    if (!m?.[1]) return failBody(404, 'not found');
    const id = decodeURIComponent(m[1]);
    const action = m[2];
    const s = this.surveys.get(id);
    const b = (req.body ?? {}) as Record<string, unknown>;

    if (req.method === 'PUT' && action === undefined) return this.put(id, s, b, req, origin);
    if (!s) return failBody(404, 'アンケートがありません');
    if (action === 'invites' || action?.startsWith('invites/'))
      return this.invitesRoute(s, req, origin, action === 'invites' ? undefined : action.slice('invites/'.length), b);
    if (req.method === 'GET' && action === 'responses')
      return json(200, {
        survey: s.definition,
        hash: s.hash,
        share: s.share,
        responses: s.responses.map((r) => ({
          rid: r.rid,
          ...(r.name === undefined ? {} : { name: r.name }),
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
      return new Response(
        s.access === 'invite'
          ? `rid,名前,status\n${s.responses.map((r) => `${r.rid},${r.name ?? ''},${r.status}`).join('\n')}\n`
          : `rid,status\n${s.responses.map((r) => `${r.rid},${r.status}`).join('\n')}\n`,
        {
          status: 200,
          headers: { 'content-type': 'text/csv' },
        },
      );
    if (req.method === 'POST' && action === 'import') return this.importRoute(s, b);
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
    const access = b.access === 'invite' ? 'invite' : 'password';
    if (access === 'invite' && share === 'collaborate')
      return inviteError(400, 'invalid-access', '招待は、配布とだけ組み合わせられます');
    if (existing && existing.access !== access) return failBody(409, 'access は、作ったあと変えられません');
    if (existing && existing.share !== share) return failBody(409, 'share は、作ったあと変えられません');
    if (existing && existing.responses.length > 0 && existing.hash !== hash && req.query.force !== '1')
      return failBody(409, '回答のある定義が、変わります');
    let password: string | undefined;
    const s: FakeSurvey = existing ?? {
      id,
      access,
      invites: [],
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
    else if (!existing && access === 'password') {
      s.password = this.generatedPassword;
      password = this.generatedPassword;
    }
    this.surveys.set(id, s);
    return json(200, {
      ok: true,
      access,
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

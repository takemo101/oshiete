// 管理者 API のクライアント（`fetch`）。認証（basic：Basic ヘッダー／access：Access のサービストークンのヘッダー）・CSRF のヘッダーを付け、HTTP のエラーを、日本語の失敗（Result）にする。
// パスワード・サービストークンは、認証のヘッダーにだけ使う（エラー文・ログに出さない）。

import type { z } from 'zod';
import { type AnswersDoc, fail, ok, parseAnswersDoc, type Result } from '../../../shared';
import { ACCESS_CLIENT_ID_ENV, ACCESS_CLIENT_SECRET_ENV, type AuthMode } from './auth';
import type { FetchLike } from './env';
import {
  type CreatedKey,
  CreatedKeySchema,
  ErrorBodySchema,
  type Invite,
  InviteListSchema,
  type IssuedInvite,
  IssuedInviteSchema,
  IssuedListSchema,
  KeyListSchema,
  type ListedKey,
  OkSchema,
  PasswordResultSchema,
  type PublishResult,
  PublishResultSchema,
  ResponsesSchema,
  type StatusChange,
  StatusChangeSchema,
  SurveyListSchema,
  type SurveySummary,
} from './schemas';

export interface HostResponse {
  readonly rid: string;
  readonly status: 'submitted' | 'partial';
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly doc: AnswersDoc;
  /** 招待のアンケートだけ：招待者の名前（記名） */
  readonly name?: string;
}

export interface ResponsesBody {
  /** 定義（管理者の定義。検査は、使う側） */
  readonly survey: unknown;
  readonly responses: readonly HostResponse[];
}

export interface PublishBody {
  readonly survey: unknown;
  readonly access?: 'password' | 'invite';
  readonly share: 'distribute' | 'collaborate';
  readonly password?: string;
  readonly noPassword?: boolean;
  readonly deadline?: string;
}

export interface PasswordBody {
  readonly password?: string;
  readonly noPassword?: boolean;
}

/** 管理者の証明（basic：ユーザー名とパスワード／access：Access のサービストークン） */
export type HostCredentials =
  | { readonly kind: 'basic'; readonly user: string; readonly password: string }
  | { readonly kind: 'access'; readonly clientId: string; readonly clientSecret: string };

function authHeaders(c: HostCredentials): Record<string, string> {
  return c.kind === 'basic'
    ? { authorization: `Basic ${Buffer.from(`${c.user}:${c.password}`, 'utf8').toString('base64')}` }
    : { 'cf-access-client-id': c.clientId, 'cf-access-client-secret': c.clientSecret };
}

type Api<T> = Promise<Result<T, string>>;

interface ApiRequest {
  readonly method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE';
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  /** 何についての呼び出しか（エラー文に出す） */
  readonly what: string;
  /** 409 のときの説明（呼び出しごとに、原因が違う） */
  readonly conflict?: string;
}

const MAX_DETAIL = 200;

interface ErrorDetail {
  /** サーバーのエラーの種類（`duplicate-name` など） */
  readonly code: string;
  /** 人が読む 1 行（読めなければ、空） */
  readonly text: string;
}

/** サーバーのエラー本文から、種類と、人が読む 1 行を取り出す。名前の一覧（`names`）は、出してよい（招待者の名前。URL・token は、本文に無い） */
function detailOf(text: string): ErrorDetail {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { code: '', text: '' }; // JSON でない本文（HTML など）は、出さない
  }
  const body = ErrorBodySchema.safeParse(raw);
  if (!body.success) return { code: '', text: '' };
  const { message, errors, error, names, kind } = body.data;
  const lines = message ? [message] : errors?.length ? errors : error ? [error] : [];
  const listed = names?.length ? `（名前: ${names.join('、')}）` : '';
  return { code: kind ?? error ?? '', text: `${lines.join(' / ')}${listed}`.slice(0, MAX_DETAIL) };
}

/** 招待まわりの、サーバーのエラーの種類（`error`）ごとの説明 */
const INVITE_ERRORS: Readonly<Record<string, string>> = {
  'not-invite-survey':
    'このアンケートは、招待モードではありません（host publish --access invite で公開したものだけ、招待者を使えます）',
  'invite-not-found': '招待者が見つかりません（host invite list <id> で確かめてください）',
  'key-limit':
    'API キーが、上限（1 つのホストに 50 個）に達しています。使わないキーを、host key delete で消してください',
  'key-not-found': 'API キーが見つかりません（host key list で確かめてください）',
};

const ACCESS_TOKEN_HINT = `サービストークンの ID・Secret（環境変数 ${ACCESS_CLIENT_ID_ENV}・${ACCESS_CLIENT_SECRET_ENV}）と、Access のアプリケーションの Service Auth ポリシーを確かめてください`;

/** access のときの、認証まわりの失敗（Access の手前で断られる場合と、Worker が断る場合がある） */
function describeAccessStatus(status: number): string | undefined {
  if (status === 401) return `Access の認証に失敗しました（401）。${ACCESS_TOKEN_HINT}`;
  if (status === 403)
    return `Access か Worker に、管理者として認められませんでした（403）。${ACCESS_TOKEN_HINT}。Worker のシークレット OSHIETE_ADMINS に token:<クライアント ID> が入っているかも、確かめてください（host deploy --auth access で設定します）`;
  if (status >= 300 && status < 400)
    return `Access のログイン画面へ、リダイレクトされました（${status}）。サービストークンが、Access に認められていません。${ACCESS_TOKEN_HINT}。アプリケーションが、/admin* と /api/admin/* を含んでいるかも、確かめてください`;
  return undefined;
}

function describeStatus(status: number, text: string, req: ApiRequest, auth: AuthMode): string {
  const { code, text: detail } = detailOf(text);
  const tail = detail ? `（サーバーの返事: ${detail}）` : '';
  const access = auth === 'access' ? describeAccessStatus(status) : undefined;
  if (access) return access;
  const known = INVITE_ERRORS[code];
  if (known) return `${known}${tail}`;
  if (code === 'duplicate-name') return `招待者の名前が、重複しています。1 人も作っていません${tail}`;
  if (code === 'invalid-name') return `招待者の名前が、使えません。1 人も作っていません${tail}`;
  if (status === 401)
    return '管理者の認証に失敗しました。ユーザー名（--user・.oshiete/host.json）と、環境変数 OSHIETE_HOST_PASSWORD を確かめてください';
  if (status === 404)
    return `${req.what}が見つかりません。URL が oshiete のホストか、アンケートの id が合っているかを確かめてください${tail}`;
  if (status === 409) return `${req.conflict ?? `${req.what}は、いまの状態では受け付けられません`}${tail}`;
  if (status === 429) return 'リクエストが多すぎます。しばらく待ってから、もう一度試してください';
  if (status >= 500) return `サーバーのエラーです（${status}）。しばらくしてから、もう一度試してください${tail}`;
  if (status >= 300 && status < 400)
    return `リダイレクトされました（${status}）。URL が正しいか確かめてください（https:// の最終的な URL を指定します）`;
  return `${req.what}が受け付けられませんでした（${status}）${tail}`;
}

const issuesOf = (e: z.ZodError): string =>
  e.issues
    .slice(0, 3)
    .map((i) => `${i.path.join('.') || '(全体)'}: ${i.message}`)
    .join('、');

export class HttpHostClient {
  readonly #base: string;
  readonly #mode: AuthMode;
  readonly #auth: Readonly<Record<string, string>>;
  readonly #fetch: FetchLike;

  constructor(opts: { baseUrl: string; credentials: HostCredentials; fetch: FetchLike }) {
    this.#base = opts.baseUrl;
    this.#mode = opts.credentials.kind;
    this.#auth = authHeaders(opts.credentials);
    this.#fetch = opts.fetch;
  }

  /** 回答者に渡す URL の元（`<base>/s/<id>`） */
  surveyUrl(id: string): string {
    return `${this.#base}/s/${encodeURIComponent(id)}`;
  }

  /** 呼び出して、成功（2xx）の本文を返す。失敗は、日本語の失敗にする */
  async #send(req: ApiRequest): Api<string> {
    const query = req.query ? `?${new URLSearchParams(req.query).toString()}` : '';
    const headers: Record<string, string> = { ...this.#auth, 'x-requested-with': 'oshiete' };
    if (req.body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await this.#fetch(`${this.#base}${req.path}${query}`, {
        method: req.method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        redirect: 'manual',
      });
    } catch (e) {
      // ネットワークの失敗：理由（接続できない・名前が引けない）を、そのまま添える
      return fail(`ホストに接続できません（${this.#base}）: ${e instanceof Error ? e.message : String(e)}`);
    }
    const text = await res.text();
    return res.status >= 200 && res.status < 300 ? ok(text) : fail(describeStatus(res.status, text, req, this.#mode));
  }

  async #json<S extends z.ZodType>(req: ApiRequest, schema: S): Api<z.infer<S>> {
    const sent = await this.#send(req);
    if (!sent.ok) return sent;
    let raw: unknown;
    try {
      raw = JSON.parse(sent.value);
    } catch {
      return fail(`${req.what}: サーバーの返事が JSON ではありません。URL が oshiete のホストか、確かめてください`);
    }
    const parsed = schema.safeParse(raw);
    return parsed.success
      ? ok(parsed.data)
      : fail(
          `${req.what}: サーバーの返事を読めません（${issuesOf(parsed.error)}）。oshiete のバージョンが、ホストと合っているか確かめてください`,
        );
  }

  listSurveys(): Api<readonly SurveySummary[]> {
    return this.#json({ method: 'GET', path: '/api/admin/surveys', what: 'アンケートの一覧' }, SurveyListSchema);
  }

  publish(id: string, body: PublishBody, force: boolean): Api<PublishResult> {
    return this.#json(
      {
        method: 'PUT',
        path: `/api/admin/surveys/${encodeURIComponent(id)}`,
        query: force ? { force: '1' } : undefined,
        body,
        what: `アンケート ${id} の公開`,
        conflict:
          '公開できません。回答のあるアンケートの定義が変わる、または share（配布・共同回答）を変えようとしています。share は、作ったあと変えられません。定義を上書きしてよいなら --force を付けてください',
      },
      PublishResultSchema,
    );
  }

  async responses(id: string): Api<ResponsesBody> {
    const got = await this.#json(
      { method: 'GET', path: `/api/admin/surveys/${encodeURIComponent(id)}/responses`, what: `アンケート ${id}` },
      ResponsesSchema,
    );
    if (!got.ok) return got;
    const responses: HostResponse[] = [];
    for (const r of got.value.responses) {
      const doc = parseAnswersDoc(r.doc);
      if (!doc.ok) return fail(`回答 ${r.rid} を読めません: ${doc.errors.join('、')}`);
      responses.push({
        rid: r.rid,
        status: r.status,
        updatedAt: r.updatedAt,
        submittedAt: r.submittedAt,
        doc: doc.value,
        ...(r.name === undefined ? {} : { name: r.name }),
      });
    }
    return ok({ survey: got.value.survey, responses });
  }

  tableCsv(id: string): Api<string> {
    return this.#send({
      method: 'GET',
      path: `/api/admin/surveys/${encodeURIComponent(id)}/table.csv`,
      what: `アンケート ${id}`,
    });
  }

  /** 保存された管理者の定義（intent を含む JSON のテキスト） */
  definitionText(id: string): Api<string> {
    return this.#send({
      method: 'GET',
      path: `/api/admin/surveys/${encodeURIComponent(id)}/definition`,
      what: `アンケート ${id}`,
    });
  }

  /** 単体 HTML（`oshiete build` と同じもの。オフライン用） */
  htmlText(id: string): Api<string> {
    return this.#send({
      method: 'GET',
      path: `/api/admin/surveys/${encodeURIComponent(id)}/html`,
      what: `アンケート ${id}`,
    });
  }

  listKeys(): Api<readonly ListedKey[]> {
    return this.#json({ method: 'GET', path: '/api/admin/keys', what: 'API キーの一覧' }, KeyListSchema).then((r) =>
      r.ok ? ok(r.value.keys) : r,
    );
  }

  /** API キーを作る。応答の `secret` は、呼んだ側が、ファイルにだけ書く（画面・ログに出さない） */
  createKey(body: {
    readonly name: string;
    readonly scope: 'full' | 'read';
    readonly expiresAt?: string;
  }): Api<CreatedKey> {
    return this.#json({ method: 'POST', path: '/api/admin/keys', body, what: 'API キーの作成' }, CreatedKeySchema);
  }

  /** API キーを消す（すぐ使えなくなる） */
  async deleteKey(id: string): Api<undefined> {
    const r = await this.#json(
      { method: 'DELETE', path: `/api/admin/keys/${encodeURIComponent(id)}`, what: `API キー ${id}` },
      OkSchema,
    );
    return r.ok ? ok(undefined) : r;
  }

  listInvites(id: string): Api<readonly Invite[]> {
    return this.#json(
      {
        method: 'GET',
        path: `/api/admin/surveys/${encodeURIComponent(id)}/invites`,
        what: `アンケート ${id} の招待者`,
      },
      InviteListSchema,
    ).then((r) => (r.ok ? ok(r.value.invites) : r));
  }

  /** 招待者を作る。応答の URL は、呼んだ側が、ファイルにだけ書く（画面・ログに出さない） */
  addInvites(id: string, names: readonly string[], expiresAt: string | undefined): Api<readonly IssuedInvite[]> {
    return this.#json(
      {
        method: 'POST',
        path: `/api/admin/surveys/${encodeURIComponent(id)}/invites`,
        body: { names, ...(expiresAt === undefined ? {} : { expiresAt }) },
        what: `アンケート ${id} の招待者`,
      },
      IssuedListSchema,
    ).then((r) => (r.ok ? ok(r.value.invites) : r));
  }

  /** URL を再発行する（古い URL は、すぐ無効になる） */
  reissueInvite(id: string, inviteId: string): Api<IssuedInvite> {
    return this.#json(
      { method: 'POST', path: this.#invitePath(id, inviteId, 'reissue'), what: `招待者 ${inviteId}` },
      IssuedInviteSchema,
    );
  }

  /** URL を無効にする（回答は、残る） */
  async revokeInvite(id: string, inviteId: string): Api<undefined> {
    const r = await this.#json(
      { method: 'POST', path: this.#invitePath(id, inviteId, 'revoke'), what: `招待者 ${inviteId}` },
      OkSchema,
    );
    return r.ok ? ok(undefined) : r;
  }

  /** 招待者を消す（回答も消える） */
  async removeInvite(id: string, inviteId: string): Api<undefined> {
    const r = await this.#json(
      { method: 'DELETE', path: this.#invitePath(id, inviteId), what: `招待者 ${inviteId}` },
      OkSchema,
    );
    return r.ok ? ok(undefined) : r;
  }

  /** 名前・期限を変える（`expiresAt: null` は、アンケートの期限に従う） */
  async updateInvite(
    id: string,
    inviteId: string,
    patch: { readonly name?: string; readonly expiresAt?: string | null },
  ): Api<undefined> {
    const r = await this.#json(
      { method: 'PATCH', path: this.#invitePath(id, inviteId), body: patch, what: `招待者 ${inviteId}` },
      OkSchema,
    );
    return r.ok ? ok(undefined) : r;
  }

  #invitePath(id: string, inviteId: string, action?: string): string {
    const base = `/api/admin/surveys/${encodeURIComponent(id)}/invites/${encodeURIComponent(inviteId)}`;
    return action === undefined ? base : `${base}/${action}`;
  }

  setPassword(id: string, body: PasswordBody): Api<{ readonly password?: string }> {
    return this.#json(
      {
        method: 'POST',
        path: `/api/admin/surveys/${encodeURIComponent(id)}/password`,
        body,
        what: `アンケート ${id}`,
      },
      PasswordResultSchema,
    );
  }

  /** 参照のみ（公開停止） */
  close(id: string, message: string | undefined): Api<StatusChange> {
    return this.#change(id, 'close', message === undefined ? {} : { message });
  }

  /** 閲覧禁止 */
  hide(id: string): Api<StatusChange> {
    return this.#change(id, 'hide', {});
  }

  /** 公開に戻す（`deadline`：省略＝変えない、null＝期限なし） */
  open(id: string, deadline: string | null | undefined): Api<StatusChange> {
    return this.#change(id, 'open', deadline === undefined ? {} : { deadline });
  }

  #change(id: string, action: 'close' | 'hide' | 'open', body: unknown): Api<StatusChange> {
    return this.#json(
      {
        method: 'POST',
        path: `/api/admin/surveys/${encodeURIComponent(id)}/${action}`,
        body,
        what: `アンケート ${id}`,
      },
      StatusChangeSchema,
    );
  }
}

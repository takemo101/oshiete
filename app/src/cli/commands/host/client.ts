// 管理者 API のクライアント（`fetch`）。認証（basic：Basic ヘッダー／access：Access のサービストークンのヘッダー）・CSRF のヘッダーを付け、HTTP のエラーを、日本語の失敗（Result）にする。
// パスワード・サービストークンは、認証のヘッダーにだけ使う（エラー文・ログに出さない）。

import type { z } from 'zod';
import { type AnswersDoc, fail, ok, parseAnswersDoc, type Result } from '../../../shared';
import { type HostApiFailure, issuesOf, type RequestLabel, readErrorBody } from './api-failure';
import type { AuthMode } from './auth';
import type { FetchLike } from './env';
import {
  type CreatedKey,
  CreatedKeySchema,
  type ImportReport,
  ImportReportSchema,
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

/** 取り込む回答ファイル 1 つ（`name` は、報告で、元のファイルに結びつける） */
export interface ImportFile {
  readonly name: string;
  readonly text: string;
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

type Api<T> = Promise<Result<T, HostApiFailure>>;

interface ApiRequest extends RequestLabel {
  readonly method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE';
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: unknown;
}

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
      return fail({ kind: 'network', base: this.#base, reason: e instanceof Error ? e.message : String(e) });
    }
    // 本文を読めない失敗は、ここでは分類せず、例外のまま（runCli の入口が、メッセージを出す）
    const text = await res.text();
    if (res.status >= 200 && res.status < 300) return ok(text);
    return fail({
      kind: 'http',
      status: res.status,
      auth: this.#mode,
      ...readErrorBody(text),
      label: { what: req.what, conflict: req.conflict },
    });
  }

  async #json<S extends z.ZodType>(req: ApiRequest, schema: S): Api<z.infer<S>> {
    const sent = await this.#send(req);
    if (!sent.ok) return sent;
    let raw: unknown;
    try {
      raw = JSON.parse(sent.value);
    } catch {
      return fail({ kind: 'malformed-response', what: req.what, problem: { type: 'not-json' } });
    }
    const parsed = schema.safeParse(raw);
    return parsed.success
      ? ok(parsed.data)
      : fail({
          kind: 'malformed-response',
          what: req.what,
          problem: { type: 'schema', issues: issuesOf(parsed.error) },
        });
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
      if (!doc.ok)
        return fail({
          kind: 'malformed-response',
          what: `アンケート ${id}`,
          problem: { type: 'answers', rid: r.rid, errors: doc.errors },
        });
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

  /** 回答ファイルを取り込む（`dryRun`：何も書かず、同じ報告を返す） */
  importFiles(id: string, files: readonly ImportFile[], dryRun: boolean): Api<ImportReport> {
    return this.#json(
      {
        method: 'POST',
        path: `/api/admin/surveys/${encodeURIComponent(id)}/import`,
        body: { files, dryRun },
        what: `アンケート ${id} の取り込み`,
      },
      ImportReportSchema,
    );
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

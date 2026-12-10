// 管理 API の呼び出し（同じオリジン。Basic 認証は、ブラウザが付ける）。失敗は `Result`、ネットワークの異常はここで受けて失敗にする。
import { fail, ok, type Result } from '../shared/result';
import { type AggregateResult, parseAggregate } from './api/aggregate';
import { type ImportReport, parseImportReport } from './api/import';
import { type Invitee, type IssuedInvite, parseInvitees, parseIssuedList, parseReissued } from './api/invites';
import { type ApiKey, type CreatedKey, type KeyScope, parseApiKeys, parseCreatedKey } from './api/keys';
import { isRecord, parseAck } from './api/parse';
import { parseResponses, type ResponseSet } from './api/responses';
import {
  type Access,
  type PasswordResult,
  type PublishResult,
  parsePasswordResult,
  parsePublishResult,
  parseSurveyList,
  type Share,
  type SurveySummary,
} from './api/survey';
import { parseWhoami, type Whoami } from './api/whoami';

export interface Failure {
  readonly kind: 'http' | 'network' | 'shape';
  /** HTTP の状態（kind が http のとき） */
  readonly status: number | undefined;
  /** 画面に出す文（サーバーが理由を返したときは、その全部） */
  readonly messages: readonly string[];
  /** 該当した名前（招待者の名前の重複・不正のとき） */
  readonly names?: readonly string[];
}

export type ApiResult<T> = Result<T, Failure>;

export interface PublishRequest {
  readonly survey: unknown;
  readonly share: Share;
  /** 招待のとき `invite`（share は distribute）。省略は、パスワード */
  readonly access?: Access;
  readonly password?: string;
  readonly noPassword?: true;
  readonly deadline?: string;
}

export interface PasswordRequest {
  readonly password?: string;
  readonly noPassword?: true;
}

/** 招待者の追加：`expiresAt`＝ISO（なければ、アンケートの期限に従う） */
export interface AddInvitesRequest {
  readonly names: readonly string[];
  readonly expiresAt?: string;
}

/** 招待者の変更：`expiresAt`＝ISO で変える・`null` でアンケートの期限に従う */
export interface UpdateInviteRequest {
  readonly name?: string;
  readonly expiresAt?: string | null;
}

/** 回答ファイルの取り込み：`dryRun:true` は、何も書かず、同じ報告だけを返す */
export interface ImportRequest {
  readonly files: readonly { readonly name: string; readonly text: string }[];
  readonly dryRun: boolean;
}

/** API キーの作成：`expiresAt`＝ISO（未来の時刻）・`null`＝無期限 */
export interface CreateKeyRequest {
  readonly name: string;
  readonly scope: KeyScope;
  readonly expiresAt: string | null;
}

export interface AdminClient {
  /** ログイン中の管理者（ヘッダーに出す） */
  whoami(): Promise<ApiResult<Whoami>>;
  listSurveys(): Promise<ApiResult<readonly SurveySummary[]>>;
  publish(id: string, request: PublishRequest, force: boolean): Promise<ApiResult<PublishResult>>;
  changePassword(id: string, request: PasswordRequest): Promise<ApiResult<PasswordResult>>;
  close(id: string, message: string | undefined): Promise<ApiResult<true>>;
  hide(id: string): Promise<ApiResult<true>>;
  /** `deadline`：ISO＝変える・`null`＝期限なし・`undefined`＝変えない */
  open(id: string, deadline: string | null | undefined): Promise<ApiResult<true>>;
  deleteSurvey(id: string): Promise<ApiResult<true>>;
  aggregate(id: string): Promise<ApiResult<AggregateResult>>;
  /** 回答の一覧と、管理者の定義（回答を、質問の種類ごとに見せるため） */
  responses(id: string): Promise<ApiResult<ResponseSet>>;
  deleteResponse(id: string, rid: string): Promise<ApiResult<true>>;
  /** 回答ファイル（`.md`・`.json`）を、匿名の回答として取り込む（配布＋パスワードのアンケートだけ） */
  importAnswers(id: string, request: ImportRequest): Promise<ApiResult<ImportReport>>;
  invitees(id: string): Promise<ApiResult<readonly Invitee[]>>;
  /** 追加：URL は、この応答にだけ出る（1 回だけ見せて、捨てる） */
  addInvites(id: string, request: AddInvitesRequest): Promise<ApiResult<readonly IssuedInvite[]>>;
  /** 再発行：古い URL は、すぐ無効になる */
  reissueInvite(id: string, inviteId: string): Promise<ApiResult<IssuedInvite>>;
  revokeInvite(id: string, inviteId: string): Promise<ApiResult<true>>;
  updateInvite(id: string, inviteId: string, request: UpdateInviteRequest): Promise<ApiResult<true>>;
  /** 回答も、消える */
  deleteInvite(id: string, inviteId: string): Promise<ApiResult<true>>;
  apiKeys(): Promise<ApiResult<readonly ApiKey[]>>;
  /** 作成：`secret` は、この応答にだけ出る（1 回だけ見せて、捨てる） */
  createKey(request: CreateKeyRequest): Promise<ApiResult<CreatedKey>>;
  /** 削除：すぐ使えなくなる */
  deleteKey(id: string): Promise<ApiResult<true>>;
  /** 全員分の表（CSV）の URL。`<a download>` で開く */
  csvHref(id: string): string;
  /** 定義（JSON・intent を含む管理者用の全体）の URL。`<a download>` で開く */
  definitionHref(id: string): string;
  /** オフライン用の単体 HTML（`oshiete build` と同じもの）の URL。`<a download>` で開く */
  htmlHref(id: string): string;
}

const failure = (kind: Failure['kind'], status: number | undefined, ...messages: string[]): Failure => ({
  kind,
  status,
  messages,
});

const UNAUTHORIZED = '管理者として認証されていません。ページを再読み込みして、ログインし直してください。';
/** 認証（Cloudflare Access）の設定が済んでいない、または公開鍵を取れないとき。サーバーが付ける印 */
const AUTH_UNAVAILABLE_KIND = 'auth-unavailable';
const AUTH_UNAVAILABLE = '管理者の認証が、まだ使える状態ではありません。設定が済むまで、管理画面は使えません。';

/** エラー本文 `{ok:false, error, errors?}` から、理由の文を取り出す（なければ、状態の番号） */
function messagesOf(status: number, body: unknown): string[] {
  if (status === 401) return [UNAUTHORIZED];
  if (status === 503 && isRecord(body) && body.kind === AUTH_UNAVAILABLE_KIND) {
    return typeof body.error === 'string' && body.error !== '' ? [AUTH_UNAVAILABLE, body.error] : [AUTH_UNAVAILABLE];
  }
  if (isRecord(body)) {
    if (typeof body.message === 'string' && body.message !== '') return [body.message];
    const listed = Array.isArray(body.errors) ? body.errors.filter((e): e is string => typeof e === 'string') : [];
    if (listed.length > 0) return listed;
    if (typeof body.error === 'string' && body.error !== '') return [body.error];
    if (isRecord(body.error) && typeof body.error.message === 'string') return [body.error.message];
  }
  return [`サーバーが、エラー（${status}）を返しました。`];
}

/** 該当の名前（`names`）。ない・形が違うときは、なし */
function namesOf(body: unknown): readonly string[] | undefined {
  if (!isRecord(body) || !Array.isArray(body.names)) return undefined;
  const names = body.names.filter((n): n is string => typeof n === 'string' && n !== '');
  return names.length > 0 ? names : undefined;
}

function parseJson(text: string): { readonly value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined; // 本文が JSON でない（空の本文など）：呼び出し側が、形の違いとして扱う
  }
}

export function createAdminClient(fetchFn: typeof fetch): AdminClient {
  async function call<T>(
    method: string,
    path: string,
    body: unknown,
    parse: (v: unknown) => T | undefined,
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { 'X-Requested-With': 'oshiete', Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let status: number;
    let text: string;
    try {
      const res = await fetchFn(path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      status = res.status;
      text = await res.text();
    } catch (e) {
      // 異常（ネットワーク）の境界：画面に失敗として見せる
      return fail(
        failure('network', undefined, `サーバーに届きませんでした（${e instanceof Error ? e.message : String(e)}）。`),
      );
    }
    const json = parseJson(text);
    if (status < 200 || status >= 300) {
      return fail({ ...failure('http', status, ...messagesOf(status, json?.value)), names: namesOf(json?.value) });
    }
    const parsed = json === undefined ? undefined : parse(json.value);
    return parsed === undefined ? fail(failure('shape', status, 'サーバーの応答の形が、想定と違います。')) : ok(parsed);
  }

  const survey = (id: string): string => `/api/admin/surveys/${encodeURIComponent(id)}`;

  return {
    whoami: () => call('GET', '/api/admin/whoami', undefined, parseWhoami),
    listSurveys: () => call('GET', '/api/admin/surveys', undefined, parseSurveyList),
    publish: (id, request, force) =>
      call('PUT', `${survey(id)}${force ? '?force=1' : ''}`, request, parsePublishResult),
    changePassword: (id, request) => call('POST', `${survey(id)}/password`, request, parsePasswordResult),
    close: (id, message) => call('POST', `${survey(id)}/close`, message === undefined ? {} : { message }, parseAck),
    hide: (id) => call('POST', `${survey(id)}/hide`, {}, parseAck),
    open: (id, deadline) => call('POST', `${survey(id)}/open`, deadline === undefined ? {} : { deadline }, parseAck),
    deleteSurvey: (id) => call('DELETE', `${survey(id)}?confirm=${encodeURIComponent(id)}`, undefined, parseAck),
    aggregate: (id) => call('GET', `${survey(id)}/aggregate`, undefined, parseAggregate),
    responses: (id) => call('GET', `${survey(id)}/responses`, undefined, parseResponses),
    deleteResponse: (id, rid) =>
      call('DELETE', `${survey(id)}/responses/${encodeURIComponent(rid)}`, undefined, parseAck),
    importAnswers: (id, request) => call('POST', `${survey(id)}/import`, request, parseImportReport),
    invitees: (id) => call('GET', `${survey(id)}/invites`, undefined, parseInvitees),
    addInvites: (id, request) => call('POST', `${survey(id)}/invites`, request, parseIssuedList),
    reissueInvite: (id, inviteId) =>
      call('POST', `${survey(id)}/invites/${encodeURIComponent(inviteId)}/reissue`, {}, parseReissued),
    revokeInvite: (id, inviteId) =>
      call('POST', `${survey(id)}/invites/${encodeURIComponent(inviteId)}/revoke`, {}, parseAck),
    updateInvite: (id, inviteId, request) =>
      call('PATCH', `${survey(id)}/invites/${encodeURIComponent(inviteId)}`, request, parseAck),
    deleteInvite: (id, inviteId) =>
      call('DELETE', `${survey(id)}/invites/${encodeURIComponent(inviteId)}`, undefined, parseAck),
    apiKeys: () => call('GET', '/api/admin/keys', undefined, parseApiKeys),
    createKey: (request) => call('POST', '/api/admin/keys', request, parseCreatedKey),
    deleteKey: (id) => call('DELETE', `/api/admin/keys/${encodeURIComponent(id)}`, undefined, parseAck),
    csvHref: (id) => `${survey(id)}/table.csv`,
    definitionHref: (id) => `${survey(id)}/definition`,
    htmlHref: (id) => `${survey(id)}/html`,
  };
}

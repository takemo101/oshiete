// 管理 API の呼び出し（同じオリジン。Basic 認証は、ブラウザが付ける）。失敗は `Result`、ネットワークの異常はここで受けて失敗にする。
import { fail, ok, type Result } from '../shared/result';
import {
  type AggregateResult,
  isRecord,
  type PasswordResult,
  type PublishResult,
  parseAck,
  parseAggregate,
  parsePasswordResult,
  parsePublishResult,
  parseResponses,
  parseSurveyList,
  parseWhoami,
  type ResponseRow,
  type Share,
  type SurveySummary,
  type Whoami,
} from './api';

export interface Failure {
  readonly kind: 'http' | 'network' | 'shape';
  /** HTTP の状態（kind が http のとき） */
  readonly status: number | undefined;
  /** 画面に出す文（サーバーが理由を返したときは、その全部） */
  readonly messages: readonly string[];
}

export type ApiResult<T> = Result<T, Failure>;

export interface PublishRequest {
  readonly survey: unknown;
  readonly share: Share;
  readonly password?: string;
  readonly noPassword?: true;
  readonly deadline?: string;
}

export interface PasswordRequest {
  readonly password?: string;
  readonly noPassword?: true;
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
  responses(id: string): Promise<ApiResult<readonly ResponseRow[]>>;
  deleteResponse(id: string, rid: string): Promise<ApiResult<true>>;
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
    const listed = Array.isArray(body.errors) ? body.errors.filter((e): e is string => typeof e === 'string') : [];
    if (listed.length > 0) return listed;
    if (typeof body.error === 'string' && body.error !== '') return [body.error];
    if (isRecord(body.error) && typeof body.error.message === 'string') return [body.error.message];
  }
  return [`サーバーが、エラー（${status}）を返しました。`];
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
    if (status < 200 || status >= 300) return fail(failure('http', status, ...messagesOf(status, json?.value)));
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
    csvHref: (id) => `${survey(id)}/table.csv`,
    definitionHref: (id) => `${survey(id)}/definition`,
    htmlHref: (id) => `${survey(id)}/html`,
  };
}

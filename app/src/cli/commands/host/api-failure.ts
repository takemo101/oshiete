// 管理者 API の失敗：生成（クライアントが、起きたことを、型で記録する）と、表示（CLI の境界で、日本語の 1 文にする）を、分ける。
// 表示は `describeFailure` だけ。認証情報（パスワード・サービストークン）は、失敗の値にも、文にも、入れない。
import type { z } from 'zod';
import { assertNever } from '../../../shared';
import { ACCESS_CLIENT_ID_ENV, ACCESS_CLIENT_SECRET_ENV, type AuthMode } from './auth';
import { ErrorBodySchema } from './schemas';

/** 失敗した呼び出しの説明（何についてか・409 のときの原因） */
export interface RequestLabel {
  /** 何についての呼び出しか（エラー文に出す） */
  readonly what: string;
  /** 409 のときの説明（呼び出しごとに、原因が違う） */
  readonly conflict?: string;
}

/** 返事の、読めなかった理由 */
export type MalformedProblem =
  | { readonly type: 'not-json' }
  | { readonly type: 'schema'; readonly issues: string }
  | { readonly type: 'answers'; readonly rid: string; readonly errors: readonly string[] };

export type HostApiFailure =
  | {
      /** サーバーが、2xx 以外を返した */
      readonly kind: 'http';
      readonly status: number;
      readonly auth: AuthMode;
      /** サーバーが返したエラーの種類（`duplicate-name` など。なければ空） */
      readonly serverKind: string;
      /** サーバーの説明（人が読む 1 行。読めなければ空） */
      readonly detail: string;
      readonly label: RequestLabel;
    }
  | { readonly kind: 'malformed-response'; readonly what: string; readonly problem: MalformedProblem }
  | { readonly kind: 'network'; readonly base: string; readonly reason: string };

const MAX_DETAIL = 200;

/** サーバーのエラー本文から、種類と、人が読む 1 行を取り出す。名前の一覧（`names`）は、出してよい（招待者の名前。URL・token は、本文に無い） */
export function readErrorBody(text: string): { serverKind: string; detail: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { serverKind: '', detail: '' }; // JSON でない本文（HTML など）は、出さない
  }
  const body = ErrorBodySchema.safeParse(raw);
  if (!body.success) return { serverKind: '', detail: '' };
  const { message, errors, error, names, kind } = body.data;
  const lines = message ? [message] : errors?.length ? errors : error ? [error] : [];
  const listed = names?.length ? `（名前: ${names.join('、')}）` : '';
  return { serverKind: kind ?? error ?? '', detail: `${lines.join(' / ')}${listed}`.slice(0, MAX_DETAIL) };
}

export const issuesOf = (e: z.ZodError): string =>
  e.issues
    .slice(0, 3)
    .map((i) => `${i.path.join('.') || '(全体)'}: ${i.message}`)
    .join('、');

/** 招待まわりの、サーバーのエラーの種類（`error`）ごとの説明 */
const INVITE_ERRORS: Readonly<Record<string, string>> = {
  'not-invite-survey':
    'このアンケートは、招待モードではありません（host publish --access invite で公開したものだけ、招待者を使えます）',
  'invite-not-found': '招待者が見つかりません（host invite list <id> で確かめてください）',
  'key-limit':
    'API キーが、上限（1 つのホストに 50 個）に達しています。使わないキーを、host key delete で消してください',
  'key-not-found': 'API キーが見つかりません（host key list で確かめてください）',
  'import-unsupported':
    'このアンケートには、回答ファイルを取り込めません（配布（--share distribute）で、パスワード（--access password）のアンケートだけです）',
  'import-limit': '1 回に送れる量を超えました（1 回に 200 ファイル・1 ファイル 1MB まで）',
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

function describeHttp(f: Extract<HostApiFailure, { kind: 'http' }>): string {
  const { status, auth, serverKind: code, detail, label: req } = f;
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

/** 失敗を、利用者に見せる 1 文にする */
export function describeFailure(f: HostApiFailure): string {
  switch (f.kind) {
    case 'http':
      return describeHttp(f);
    case 'network':
      // 理由（接続できない・名前が引けない）を、そのまま添える
      return `ホストに接続できません（${f.base}）: ${f.reason}`;
    case 'malformed-response': {
      const p = f.problem;
      switch (p.type) {
        case 'not-json':
          return `${f.what}: サーバーの返事が JSON ではありません。URL が oshiete のホストか、確かめてください`;
        case 'schema':
          return `${f.what}: サーバーの返事を読めません（${p.issues}）。oshiete のバージョンが、ホストと合っているか確かめてください`;
        case 'answers':
          return `回答 ${p.rid} を読めません: ${p.errors.join('、')}`;
        default:
          return assertNever(p);
      }
    }
    default:
      return assertNever(f);
  }
}

/** 失敗の一覧を、`failure(...)` に渡せる文にする */
export const describeFailures = (errors: readonly HostApiFailure[]): string[] => errors.map(describeFailure);

// ホスト型の失敗（Error：想定内で、呼び出し元が対処する）。文字ではなく、判別共用体で持つ。
import { invariant } from '../result';
import type { InputIssue } from '../session';
import type { Access, Share } from './ids';

export type HostError =
  /** アンケートがない、または閲覧禁止（区別しない） */
  | { readonly kind: 'not-found' }
  | { readonly kind: 'invalid-input'; readonly issues: readonly InputIssue[] }
  /** 参照のみ・期限切れ：回答を書けない */
  | { readonly kind: 'closed' }
  /** パスワードが違う */
  | { readonly kind: 'wrong-password' }
  /** 試行が多すぎる */
  | { readonly kind: 'throttled' }
  /** 回答があるのに、定義が変わる（`force` で上書き） */
  | { readonly kind: 'definition-changed'; readonly responses: number }
  /** 共有のしかたは、作ったあと変えられない */
  | { readonly kind: 'share-changed'; readonly current: Share }
  | { readonly kind: 'too-large'; readonly bytes: number; readonly max: number }
  /** 削除の確認（`?confirm=<id>`）が、合わない */
  | { readonly kind: 'confirm-required'; readonly id: string }
  | { readonly kind: 'response-not-found' }
  /** 入り方（パスワード・招待）は、作ったあと変えられない */
  | { readonly kind: 'access-changed'; readonly current: Access }
  /** 招待者の名前が、重なる（本文の中・すでにいる人との間）。1 人も作らない */
  | { readonly kind: 'duplicate-name'; readonly names: readonly string[] }
  /** 招待者の名前が、不正（空・長すぎる・制御文字）。`names`＝該当の名前 */
  | { readonly kind: 'invalid-name'; readonly names: readonly string[] }
  | { readonly kind: 'invite-not-found' }
  /** 招待のアンケートではない（招待者の操作） */
  | { readonly kind: 'not-invite-survey' }
  /** 招待のアンケートには、パスワードがない */
  | { readonly kind: 'not-password-survey' }
  | { readonly kind: 'invite-limit'; readonly max: number }
  /** 取り消された招待の URL（回答者に、専用のページを出す） */
  | { readonly kind: 'invite-revoked' }
  /** API キーの認証に失敗（ない・形が違う・期限切れ・削除済み。区別しない） */
  | { readonly kind: 'unauthorized' }
  /** API キーの入力の誤り（名前・権限・期限） */
  | { readonly kind: 'invalid-key'; readonly issues: readonly InputIssue[] }
  | { readonly kind: 'key-limit'; readonly max: number }
  | { readonly kind: 'key-not-found' }
  /** 回答があるので、定義を差し替えられない */
  | { readonly kind: 'has-responses'; readonly responses: number }
  /** 同じ ID のアンケートが、すでにある */
  | { readonly kind: 'already-exists'; readonly id: string }
  /** 回答ファイルの取り込みは、配布＋パスワードのアンケートだけ */
  | { readonly kind: 'import-unsupported'; readonly reason: 'collaborate' | 'invite' }
  /** 取り込みの上限（1 回 200 ファイル・1 ファイル 1MB）を超えた */
  | { readonly kind: 'import-limit'; readonly detail: string };

export function describeHostError(e: HostError): readonly string[] {
  switch (e.kind) {
    case 'not-found':
      return ['見つかりません'];
    case 'invalid-input':
      return e.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message));
    case 'closed':
      return ['このアンケートは、受け付けを終えています（参照だけです）'];
    case 'wrong-password':
      return ['パスワードが違います'];
    case 'throttled':
      return ['試行が多すぎます。しばらくしてから、やり直してください'];
    case 'definition-changed':
      return [
        `回答が ${e.responses} 件あり、定義が変わります。上書きするには、force（?force=1・--force）を付けてください（回答は残りますが、質問と合わなくなることがあります）`,
      ];
    case 'share-changed':
      return [`共有のしかた（share）は、作ったあと変えられません（いまは ${e.current}）`];
    case 'too-large':
      return [`定義が大きすぎます（${e.bytes} バイト。${e.max} バイトまで）。画像を小さくしてください`];
    case 'confirm-required':
      return [`削除するには、?confirm=${e.id} を付けてください（回答も消えます）`];
    case 'response-not-found':
      return ['その回答は、ありません'];
    case 'access-changed':
      return [`入り方（access）は、作ったあと変えられません（いまは ${e.current}）`];
    case 'duplicate-name':
      return [`名前が重なっています（1 人も作っていません）: ${e.names.join('、')}`];
    case 'invalid-name':
      return [
        `名前が正しくありません（1〜60 文字。制御文字は使えません）: ${e.names.map((n) => JSON.stringify(n)).join('、')}`,
      ];
    case 'invite-not-found':
      return ['その招待者は、いません'];
    case 'not-invite-survey':
      return ['招待のアンケートではありません（招待者は、招待のアンケートだけに作れます）'];
    case 'not-password-survey':
      return ['招待のアンケートには、パスワードはありません'];
    case 'unauthorized':
      return ['認証が必要です'];
    case 'invalid-key':
      return e.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message));
    case 'key-limit':
      return [`API キーは、1 つのホストに ${e.max} 個までです。使わないキーを、削除してください`];
    case 'key-not-found':
      return ['その API キーは、ありません'];
    case 'has-responses':
      return [
        `回答が ${e.responses} 件あるので、定義を差し替えられません。新しい ID で公開し直すか、回答を pull で取ってから、削除してください`,
      ];
    case 'already-exists':
      return [`ID「${e.id}」のアンケートは、すでにあります（定義の ID を変えてください）`];
    case 'import-unsupported':
      return [
        e.reason === 'invite'
          ? '招待（記名）のアンケートには、回答ファイルを取り込めません（回答は、招待者の名前に結びつくため）'
          : '共同回答のアンケートには、管理者の取り込みはできません（回答は、1 つだけを、全員で編集します）',
      ];
    case 'import-limit':
      return [e.detail];
    case 'invite-revoked':
      return ['この招待は、取り消されました'];
    case 'invite-limit':
      return [`招待者は、1 つのアンケートに ${e.max} 人までです`];
  }
}

/** 失敗の 1 件目（`Result` の失敗には、理由が 1 つ以上ある）。HTTP の状態・JSON と、MCP の結果への変換は、呼び出し側で別 */
export function firstError(errors: readonly HostError[]): HostError {
  const [e] = errors;
  invariant(e !== undefined, '失敗には、理由が 1 つ以上あります');
  return e;
}

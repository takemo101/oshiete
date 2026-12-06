// ホスト型の失敗（Error：想定内で、呼び出し元が対処する）。文字ではなく、判別共用体で持つ。
import type { InputIssue } from '../session';
import type { Share } from './ids';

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
  /** 共同回答は、フェーズ 2 */
  | { readonly kind: 'collaborate-unavailable' };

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
    case 'collaborate-unavailable':
      return ['共同回答は、まだ使えません'];
  }
}

// AI モードの失敗（Error：想定内で、呼び出し元が対処する）。文字ではなく、判別共用体で持つ（docs/design-principles.md の 5）。
// 日本語の文面は messages.ts（画面・CLI・サーバーが、`kind` から作る）。

/** 入力（HTTP の本文・CLI の標準入力）の、形の問題 1 件。`path` は `answers.tool` のような、本文の中の位置 */
export interface InputIssue {
  readonly path: string;
  readonly message: string;
}

export type SessionError =
  | { readonly kind: 'not-found'; readonly session: string }
  | { readonly kind: 'invalid-input'; readonly issues: readonly InputIssue[] }
  /** 終了したセッションは、送信・返信を受けない */
  | { readonly kind: 'closed' }
  /** 未処理の送信が複数あるのに、round がない */
  | { readonly kind: 'round-required'; readonly pending: readonly number[] }
  | { readonly kind: 'unknown-round'; readonly round: number; readonly pending: readonly number[] }
  /** append・addOptions・declineMore・close のどれもない */
  | { readonly kind: 'empty-reply' }
  /** 「別の案を見たい」の round には、addOptions か declineMore が要る */
  | { readonly kind: 'more-needs-reply'; readonly round: number }
  /** declineMore を渡したが、処理する「別の案」の依頼がない */
  | { readonly kind: 'no-more-to-decline' }
  | { readonly kind: 'add-and-decline' }
  /** 別の質問の「別の案を見たい」が、まだ処理されていない */
  | { readonly kind: 'more-pending'; readonly question: string }
  | { readonly kind: 'unknown-question'; readonly question: string }
  | { readonly kind: 'not-compare'; readonly question: string }
  | { readonly kind: 'more-not-allowed'; readonly question: string }
  | { readonly kind: 'question-id-reused'; readonly path: string; readonly id: string }
  | { readonly kind: 'section-id-reused'; readonly path: string; readonly id: string }
  | { readonly kind: 'option-id-reused'; readonly path: string; readonly question: string; readonly id: string }
  | { readonly kind: 'too-many-options'; readonly question: string; readonly total: number; readonly max: number }
  /** 足した定義が、`parseSurvey` を通らない（path は `append[0].questions[1](id).…` のように、入力の側へ直してある） */
  | { readonly kind: 'invalid-definition'; readonly path: string; readonly message: string }
  /** 保存してあった round の番号が、1 から連続していない（保存先の破損） */
  | { readonly kind: 'broken-rounds'; readonly detail: string };

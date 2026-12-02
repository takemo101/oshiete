// `SessionError` の日本語の文面。ドメイン（Session）は文面を持たず、画面・CLI・サーバーが、`kind` から作る（docs/design-principles.md の 5）。
import { assertNever } from '../result';
import type { SessionError } from './errors';

const list = (ns: readonly number[]): string => (ns.length > 0 ? ns.join('、') : 'なし');

/** 失敗の文面（1 件につき 1 つ。CLI の `errors[]`・HTTP の `error` に使う） */
export function describeError(e: SessionError): string[] {
  switch (e.kind) {
    case 'not-found':
      return [`セッション "${e.session}" がありません。先に oshiete open <survey.json> で作ってください`];
    case 'invalid-input':
      return e.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message));
    case 'closed':
      return ['このセッションは、すでに終了しています'];
    case 'round-required':
      return [`未処理の送信が複数あります（${list(e.pending)}）。round で、どれを処理するか指定してください`];
    case 'unknown-round':
      return [`round ${e.round} は、未処理の送信ではありません（未処理: ${list(e.pending)}）`];
    case 'empty-reply':
      return [
        'append・addOptions・declineMore・message・close のどれかが必要です（何もしない返信は、できません）。深掘りするなら append、案を足すなら addOptions、次の質問をしないなら message、終えるなら close を渡します',
      ];
    case 'more-needs-reply':
      return [
        `round ${e.round} は「別の案を見たい」の依頼です。addOptions で案を足すか、declineMore で、断る理由（相手向けの 1 文）を渡してください`,
      ];
    case 'no-more-to-decline':
      return ['declineMore を使えるのは、「別の案を見たい」の依頼（poll の kind が "more"）を処理するときだけです'];
    case 'add-and-decline':
      return ['addOptions と declineMore は、同時に渡せません'];
    case 'more-pending':
      return [
        `ほかの質問（${e.question}）の「別の案」が、まだ処理されていません。AI の返事を待ってから、もう一度お願いしてください`,
      ];
    case 'unknown-question':
      return [`質問 "${e.question}" は、定義にありません`];
    case 'not-compare':
      return [`質問 "${e.question}" は compare ではありません（案を足せるのは compare の質問だけです）`];
    case 'more-not-allowed':
      return [`質問 "${e.question}" は、「別の案を見たい」を許していません（allowMore が false です）`];
    case 'question-id-reused':
      return [
        `${e.path}: 質問 id "${e.id}" は、すでに使われています（質問 id は、使い回せません。同じことを、もう一度聞くときも、新しい id にします）`,
      ];
    case 'section-id-reused':
      return [`${e.path}: 節の id "${e.id}" が、すでに使われています`];
    case 'option-id-reused':
      return [`${e.path}: 案の id "${e.id}" は、質問 "${e.question}" で、すでに使われています（新しい id にします）`];
    case 'too-many-options':
      return [`質問 "${e.question}" の案が多すぎます（${e.total} 案になります。compare は ${e.max} 案までです）`];
    case 'invalid-definition':
      return [`${e.path}: ${e.message}`];
    case 'broken-rounds':
      return [`保存してある往復の記録が壊れています: ${e.detail}`];
    default:
      return assertNever(e);
  }
}

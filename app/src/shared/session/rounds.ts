// 往復（Round）：「AI に送る」（submit）と「別の案を見たい」（more）の記録。`Session` の内側の、First Class Collection。
// 不変：操作は、新しい `Rounds` を返す。番号は 1 から連続（不変条件）。
import type { AnswerEntry, AnswersDoc } from '../answers';
import type { QuestionId } from '../ids';
import { isObject } from '../json';
import { fail, ok, type Result } from '../result';
import type { SessionError } from './errors';

interface RoundBase {
  /** 往復の番号（1 から連続） */
  readonly n: number;
  readonly submittedAt: string;
  /** AI が `apply` した時刻。未処理なら null */
  readonly appliedAt: string | null;
  /** 送った時点の回答ファイル */
  readonly doc: AnswersDoc;
  /** 前の往復から、新しく答えた質問 */
  readonly newIds: readonly string[];
  /** 前の往復から、直された質問 */
  readonly changedIds: readonly string[];
}

/** 「AI に送る」 */
export interface SubmitRound extends RoundBase {
  readonly kind: 'submit';
}

/** compare の「別の案を見たい」 */
export interface MoreRound extends RoundBase {
  readonly kind: 'more';
  readonly question: QuestionId;
  readonly count: number;
  readonly prompt: string;
}

export type Round = SubmitRound | MoreRound;

export interface MoreRequest {
  readonly question: QuestionId;
  readonly count: number;
  readonly prompt: string;
}

/* ---------- 前の往復との差 ---------- */

const hasKeys = (o: object | undefined): boolean => o !== undefined && Object.keys(o).length > 0;

/** 触った質問（答え・補足・案ごとの意見・ピンのどれかがある） */
const touched = (e: AnswerEntry | undefined): boolean =>
  e !== undefined &&
  ((e.status !== 'unanswered' && e.status !== 'skipped') ||
    !!e.comment ||
    hasKeys(e.notes) ||
    (e.pins?.length ?? 0) > 0);

/** キーの順に依らない、JSON の文字列（比較用） */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObject(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

const signature = (e: AnswerEntry): string =>
  stable([e.status, e.value ?? null, e.other ?? null, e.comment ?? null, e.notes ?? null, e.pins ?? null]);

/** 前の送信（doc）との差：新しく答えた質問と、直された質問 */
export function diffDocs(
  prev: AnswersDoc | null,
  doc: AnswersDoc,
): { readonly newIds: string[]; readonly changedIds: string[] } {
  const before = new Map((prev?.answers ?? []).map((e) => [e.id, e]));
  const newIds: string[] = [];
  const changedIds: string[] = [];
  for (const e of doc.answers) {
    const p = before.get(e.id);
    if (touched(e) && !touched(p)) newIds.push(e.id);
    else if (p !== undefined && touched(p) && signature(p) !== signature(e)) changedIds.push(e.id);
  }
  return { newIds, changedIds };
}

/* ---------- Rounds ---------- */

export class Rounds {
  private constructor(private readonly items: readonly Round[]) {}

  static readonly none = new Rounds([]);

  /** 保存してあった往復を読み戻す。番号が 1 から連続していなければ失敗（保存先の破損） */
  static restore(items: readonly Round[]): Result<Rounds, SessionError> {
    const sorted = [...items].sort((a, b) => a.n - b.n);
    const bad = sorted.findIndex((r, i) => r.n !== i + 1);
    if (bad >= 0) {
      return fail({ kind: 'broken-rounds', detail: `番号が連続していません（${sorted.map((r) => r.n).join('、')}）` });
    }
    return ok(new Rounds(sorted));
  }

  get all(): readonly Round[] {
    return this.items;
  }

  get length(): number {
    return this.items.length;
  }

  /** 次に作る往復の番号 */
  next(): number {
    return this.items.length + 1;
  }

  find(n: number): Round | undefined {
    return this.items[n - 1];
  }

  /** 未処理の往復（古い順） */
  pending(): readonly Round[] {
    return this.items.filter((r) => r.appliedAt === null);
  }

  oldestPending(): Round | undefined {
    return this.items.find((r) => r.appliedAt === null);
  }

  /** 未処理の「別の案を見たい」（なければ undefined） */
  pendingMore(): MoreRound | undefined {
    return this.items.find((r): r is MoreRound => r.kind === 'more' && r.appliedAt === null);
  }

  /** 未処理の「AI に送る」（古い順）。画面は、あれば返事を待つ。再送信は、最後のものを更新する */
  pendingSubmits(): readonly SubmitRound[] {
    return this.items.filter((r): r is SubmitRound => r.kind === 'submit' && r.appliedAt === null);
  }

  /** n の 1 つ前の往復の回答（差を求める基準） */
  previousDoc(n: number): AnswersDoc | null {
    return this.find(n - 1)?.doc ?? null;
  }

  /** 「AI に送る」：未処理の送信があれば、新しい往復を作らず、それを更新する */
  submit(doc: AnswersDoc, now: string): { readonly rounds: Rounds; readonly round: SubmitRound } {
    const existing = this.pendingSubmits().at(-1);
    const n = existing?.n ?? this.next();
    const round: SubmitRound = {
      kind: 'submit',
      n,
      submittedAt: now,
      appliedAt: null,
      doc,
      ...diffDocs(this.previousDoc(n), doc),
    };
    return { rounds: this.put(round), round };
  }

  /** 「別の案を見たい」：同じ質問の未処理の依頼があれば、それを更新する（再送）。別の質問の依頼が未処理なら、失敗（同時に 1 つの質問だけ） */
  more(
    req: MoreRequest,
    doc: AnswersDoc,
    now: string,
  ): Result<{ readonly rounds: Rounds; readonly round: MoreRound }, SessionError> {
    const existing = this.pendingMore();
    if (existing !== undefined && existing.question !== req.question) {
      return fail({ kind: 'more-pending', question: existing.question });
    }
    const n = existing?.n ?? this.next();
    const round: MoreRound = {
      kind: 'more',
      n,
      submittedAt: now,
      appliedAt: null,
      doc,
      ...diffDocs(this.previousDoc(n), doc),
      ...req,
    };
    return ok({ rounds: this.put(round), round });
  }

  /** 往復 n を処理済みにする */
  apply(n: number, now: string): Rounds {
    return new Rounds(this.items.map((r) => (r.n === n ? { ...r, appliedAt: now } : r)));
  }

  private put(round: Round): Rounds {
    return new Rounds(
      round.n > this.items.length ? [...this.items, round] : this.items.map((r) => (r.n === round.n ? round : r)),
    );
  }
}

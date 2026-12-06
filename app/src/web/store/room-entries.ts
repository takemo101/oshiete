// 共同回答：回答シートの 1 つの質問の回答（`Answer`）と、サーバーとやりとりする形（回答ファイルの 1 件 `AnswerEntry`）の、行き来。
// 回答ファイルの書き出し・取り込み（shared の `buildAnswersDoc`・`importAnswers`）をそのまま使う：同じ規則で、書き出す・読み込む。
import {
  ANSWERS_FORMAT,
  type Answer,
  type AnswerEntry,
  type AnswerSheet,
  type AnswersDoc,
  buildAnswersDoc,
  importAnswers,
  type Survey,
} from '../../shared';

/**
 * 質問ごとの、送る形。回答がなければ `null`（その質問の回答を消す）。
 * 条件で隠れている質問（`skipped`）は、値を持たない形になるので、送らない（含めない）。
 */
export function entriesOf(
  survey: Survey,
  sheet: AnswerSheet,
  qids: readonly string[],
): ReadonlyMap<string, AnswerEntry | null> {
  const wanted = new Set(qids);
  const doc = buildAnswersDoc(survey, sheet);
  const out = new Map<string, AnswerEntry | null>();
  for (const entry of doc.answers) {
    if (!wanted.has(entry.id) || entry.status === 'skipped') continue;
    out.set(entry.id, sheet.answers[entry.id] === undefined ? null : entry);
  }
  return out;
}

export interface ImportedEntries {
  /** 読めた回答（質問 id → 回答）。回答のない（空の）質問は、含まない */
  readonly answers: ReadonlyMap<string, Answer>;
  /** 定義にない・型が違う質問（取り込まない） */
  readonly ignored: ReadonlySet<string>;
}

/** サーバーから届いた回答（回答ファイルの 1 件）を、いまの定義の `Answer` にする */
export function answersFromEntries(survey: Survey, entries: readonly AnswerEntry[]): ImportedEntries {
  const doc: AnswersDoc = {
    format: ANSWERS_FORMAT,
    survey: { id: survey.id, title: survey.title, round: survey.round },
    status: 'partial',
    progress: {
      total: 0,
      requiredMissing: 0,
      answered: 0,
      unknown: 0,
      declined: 0,
      partial: 0,
      unanswered: 0,
      skipped: 0,
    },
    exportedAt: '',
    answers: entries,
  };
  const imported = importAnswers(survey, doc);
  return { answers: new Map(Object.entries(imported.sheet.answers)), ignored: new Set(imported.ignored) };
}

/** 同じ回答か（キーの並び・`undefined` の項目の有無は、見ない） */
export function sameEntry(a: AnswerEntry | null | undefined, b: AnswerEntry | null | undefined): boolean {
  if (a == null || b == null) return a == null && b == null;
  return sameJson(a, b);
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const left = Object.entries(a).filter(([, v]) => v !== undefined);
  const right = Object.entries(b).filter(([, v]) => v !== undefined);
  if (left.length !== right.length) return false;
  const other = new Map(right);
  return left.every(([k, v]) => other.has(k) && sameJson(v, other.get(k)));
}

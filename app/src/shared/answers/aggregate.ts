// 回答の集計（純粋）。`oshiete collect`（回答ファイルの束）と、ホスト型の管理 API（`GET …/aggregate`）が、同じ関数を使う。
// 質問ごとに、人数・平均・自由記述・compare の意見とピンを数える。回答者は、呼ぶ側が付けるラベル（`who`）で区別する。
import { isAnswerable } from '../survey/kinds';
import type { Question, QuestionType, Survey } from '../survey/types';
import type { AnswerEntry, AnswerStatus, AnswersDoc, AnswerValue } from './types';

/** 回答者のラベルつきの回答ファイルの中身 */
export interface LabeledDoc {
  readonly who: string;
  readonly doc: AnswersDoc;
}

const round = (n: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
const mean = (list: readonly number[]): number | null =>
  list.length ? round(list.reduce((a, b) => a + b, 0) / list.length) : null;
const pct = (count: number, n: number): number => (n ? round((count / n) * 100, 1) : 0);
const oneLine = (s: unknown): string =>
  String(s ?? '')
    .replace(/\s*\n\s*/g, ' ')
    .trim();

export interface TextItem {
  readonly respondent: string;
  readonly kind: 'answer' | 'other' | 'comment';
  readonly text: string;
}

interface OptionRef {
  readonly id: string;
  readonly label: string;
}

/** compare：案ごとの意見（案を選んでいなくても出す） */
export interface NoteItem {
  readonly respondent: string;
  readonly option: OptionRef;
  readonly text: string;
}

/** compare：ピン */
export interface PinItem {
  readonly respondent: string;
  readonly option: OptionRef;
  readonly where: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

export interface QuestionTally {
  readonly id: string;
  readonly section?: string;
  readonly type: string;
  readonly question: string;
  readonly statuses: Record<AnswerStatus, number>;
  readonly counts: Record<string, unknown>;
  readonly texts: readonly TextItem[];
  readonly notes?: readonly NoteItem[];
  readonly pins?: readonly PinItem[];
}

/** 質問の一覧の 1 件（定義があれば、定義の質問。なければ、回答の中で見つかったもの） */
interface Item {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly section?: string;
  readonly question?: Question;
}

function catalog(survey: Survey | null, docs: readonly LabeledDoc[]): Item[] {
  if (survey) {
    return survey.questions.filter(isAnswerable).map((q) => ({
      id: q.id,
      type: q.type,
      title: q.title,
      section: survey.sections.find((s) => s.id === q.sectionId)?.title,
      question: q,
    }));
  }
  const seen = new Map<string, Item>();
  for (const { doc } of docs) {
    for (const e of doc.answers)
      if (!seen.has(e.id)) seen.set(e.id, { id: e.id, type: e.type, title: e.question, section: e.section });
  }
  return [...seen.values()];
}

interface Answerer {
  readonly who: string;
  readonly e: AnswerEntry;
}

const labelIn = (list: readonly OptionRef[] | undefined, id: string): string =>
  list?.find((x) => x.id === id)?.label ?? id;
const listOf = (v: AnswerValue | undefined): readonly (string | number)[] =>
  v === undefined ? [] : Array.isArray(v) ? v : typeof v === 'string' || typeof v === 'number' ? [v] : [];
const numbersOf = (values: readonly (AnswerValue | undefined)[]): number[] =>
  values.filter((v): v is number => typeof v === 'number');
type RecordValue = Readonly<Record<string, string | number | readonly string[]>>;
const isList = (v: unknown): v is readonly unknown[] => Array.isArray(v);
const recordOf = (v: AnswerValue | undefined): RecordValue | undefined =>
  typeof v === 'object' && !isList(v) ? v : undefined;

/** 質問の種類ごとの集計。`q` は定義の質問（定義がなければ undefined）、`values` は答えた人の回答 */
type Tally = (
  q: Question | undefined,
  values: readonly (AnswerValue | undefined)[],
  n: number,
) => Record<string, unknown>;

/** 選択肢ごとの人数（定義があれば、定義の順。選ばれなかった選択肢も 0 人で出す。定義にない id は、あとに足す） */
const optionCounts: Tally = (q, values, n) => {
  const options = q && 'options' in q ? q.options : undefined;
  const count = new Map<string, number>();
  for (const v of values) for (const id of listOf(v)) count.set(String(id), (count.get(String(id)) ?? 0) + 1);
  const ids: string[] = options ? options.map((o) => o.id) : [];
  for (const id of count.keys()) if (!ids.includes(id)) ids.push(id);
  return {
    n,
    options: ids.map((id) => ({
      id,
      label: labelIn(options, id),
      count: count.get(id) ?? 0,
      percent: pct(count.get(id) ?? 0, n),
    })),
  };
};

const justN: Tally = (_q, _values, n) => ({ n });

/** 種類ごとの集計（質問の種類を足すと、ここが型エラーになる） */
const TALLY: { readonly [K in QuestionType]: Tally } = {
  single: optionCounts,
  yesno: optionCounts,
  multi: optionCounts,
  compare: optionCounts,
  scale: (q, values, n) => {
    const dist: Record<string, number> = {};
    if (q?.type === 'scale') for (let v = q.min; v <= q.max; v++) dist[v] = 0;
    for (const v of values) dist[String(v)] = (dist[String(v)] ?? 0) + 1;
    return { n, average: mean(numbersOf(values)), distribution: dist };
  },
  number: (_q, values, n) => {
    const nums = numbersOf(values);
    return {
      n,
      average: mean(nums),
      min: nums.length ? Math.min(...nums) : null,
      max: nums.length ? Math.max(...nums) : null,
    };
  },
  date: (_q, values, n) => ({ n, values: values.filter((v): v is string => typeof v === 'string').sort() }),
  rank: (q, values, n) => {
    const options = q?.type === 'rank' ? q.options : undefined;
    const stat = new Map<string, { ranks: number[]; first: number }>();
    for (const v of values) {
      (isList(v) ? v : []).forEach((id, i) => {
        const s = stat.get(String(id)) ?? { ranks: [], first: 0 };
        s.ranks.push(i + 1);
        if (i === 0) s.first++;
        stat.set(String(id), s);
      });
    }
    const ids: string[] = options ? options.map((o) => o.id) : [];
    for (const id of stat.keys()) if (!ids.includes(id)) ids.push(id);
    return {
      n,
      options: ids.map((id) => {
        const s = stat.get(id);
        return {
          id,
          label: labelIn(options, id),
          count: s ? s.ranks.length : 0,
          first: s ? s.first : 0,
          averageRank: s ? mean(s.ranks) : null,
        };
      }),
    };
  },
  matrix: (q, values, n) => {
    const def = q?.type === 'matrix' ? q : undefined;
    const rows: { id: string; label: string }[] = def ? def.rows.map((r) => ({ id: r.id, label: r.label })) : [];
    const cells = new Map<string, number>();
    const cellKey = (row: string, col: string): string => `${row}\u0000${col}`;
    for (const v of values) {
      const rec = recordOf(v);
      if (!rec) continue;
      for (const [row, x] of Object.entries(rec)) {
        if (!rows.some((r) => r.id === row)) rows.push({ id: row, label: row });
        for (const col of isList(x) ? x : [x])
          cells.set(cellKey(row, String(col)), (cells.get(cellKey(row, String(col))) ?? 0) + 1);
      }
    }
    const cols: string[] = def ? def.columns.map((c) => c.id) : [];
    for (const key of cells.keys()) {
      const col = key.split('\u0000')[1] ?? '';
      if (!cols.includes(col)) cols.push(col);
    }
    return {
      n,
      rows: rows.map((r) => ({
        id: r.id,
        label: r.label,
        columns: cols.map((c) => ({
          id: c,
          label: labelIn(def?.columns, c),
          count: cells.get(cellKey(r.id, c)) ?? 0,
        })),
      })),
    };
  },
  allocate: (q, values, n) => {
    const def = q?.type === 'allocate' ? q : undefined;
    const ids: string[] = def ? def.options.map((o) => o.id) : [];
    const sums = new Map<string, number>();
    for (const v of values) {
      const rec = recordOf(v);
      if (!rec) continue;
      for (const [id, x] of Object.entries(rec)) {
        if (typeof x !== 'number') continue;
        if (!ids.includes(id)) ids.push(id);
        sums.set(id, (sums.get(id) ?? 0) + x);
      }
    }
    return {
      n,
      unit: def?.unit ?? '',
      options: ids.map((id) => ({
        id,
        label: labelIn(def?.options, id),
        average: n ? round((sums.get(id) ?? 0) / n) : null,
      })),
    };
  },
  // 自由記述は、texts に出す。info は、答えがない
  text: justN,
  list: justN,
  info: justN,
};

/** 回答ファイルの type は文字列：定義にない種類（新しい版の回答など）は、人数だけ */
const tallyOf = (type: string): Tally => Object.entries(TALLY).find(([k]) => k === type)?.[1] ?? justN;

/** 質問ごとの集計。`answered` は、答えた人（status が answered）の回答 */
function tally(item: Item, answered: readonly Answerer[]): Record<string, unknown> {
  return tallyOf(item.type)(
    item.question,
    answered.map(({ e }) => e.value),
    answered.length,
  );
}

export interface Tallied {
  readonly questions: readonly QuestionTally[];
  readonly warnings: readonly string[];
}

/** 質問ごとの集計。`survey` がなければ、回答の中で見つかった質問を、回答の順に集計する */
export function tallyQuestions(survey: Survey | null, docs: readonly LabeledDoc[]): Tallied {
  const warnings: string[] = [];
  const items = catalog(survey, docs);
  const byId = docs.map(({ doc }) => new Map(doc.answers.map((e) => [e.id, e])));
  if (survey) {
    const known = new Set(items.map((i) => i.id));
    const extra = new Set<string>();
    for (const { doc } of docs) for (const e of doc.answers) if (!known.has(e.id)) extra.add(e.id);
    if (extra.size) warnings.push(`定義にない質問の回答は、集計していません: ${[...extra].join('、')}`);
  }
  const questions: QuestionTally[] = items.map((item) => {
    const statuses: Record<AnswerStatus, number> = {
      answered: 0,
      unknown: 0,
      declined: 0,
      partial: 0,
      unanswered: 0,
      skipped: 0,
    };
    const answered: Answerer[] = [];
    const texts: TextItem[] = [];
    const notes: NoteItem[] = [];
    const pins: PinItem[] = [];
    const compare = item.type === 'compare';
    const optionOf = (id: string): OptionRef => ({
      id,
      label: item.question?.type === 'compare' ? labelIn(item.question.options, id) : id,
    });
    docs.forEach(({ who }, i) => {
      const e = byId[i]?.get(item.id);
      if (!e || (survey && e.type !== item.type)) return;
      statuses[e.status]++;
      if (e.status === 'answered') {
        answered.push({ who, e });
        if (item.type === 'text' || item.type === 'list')
          texts.push({ respondent: who, kind: 'answer', text: String(e.text) });
      }
      if (e.other) texts.push({ respondent: who, kind: 'other', text: String(e.other) });
      if (e.comment) texts.push({ respondent: who, kind: 'comment', text: String(e.comment) });
      if (compare) {
        for (const [opt, text] of Object.entries(e.notes ?? {}))
          notes.push({ respondent: who, option: optionOf(opt), text });
        for (const p of e.pins ?? [])
          pins.push({ respondent: who, option: optionOf(p.opt), where: p.where, x: p.x, y: p.y, text: p.text });
      }
    });
    return {
      id: item.id,
      ...(item.section ? { section: item.section } : {}),
      type: item.type,
      question: oneLine(item.title),
      statuses,
      counts: tally(item, answered),
      texts,
      ...(compare ? { notes, pins } : {}),
    };
  });
  return { questions, warnings };
}

const medianOf = (list: readonly number[]): number | null => {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const m = sorted.length % 2 === 1 ? sorted[mid] : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  return m === undefined ? null : round(m);
};

/**
 * 質問 1 つぶんの集計（ホスト型の管理 API が返す形）。`n` は、答えた人数。
 * 統計（options・distribution・average・median・min・max・unit・rows・values）は、質問の種類ごとに、そのまま並ぶ。
 * `median` は scale・number だけ（scale には、答えられた値の最小・最大も付く）。回答者のラベル（`texts` など）は、呼ぶ側が付けたもの。
 */
export interface Aggregate {
  readonly id: string;
  readonly section?: string;
  readonly type: string;
  readonly question: string;
  readonly n: number;
  readonly statuses: Readonly<Record<AnswerStatus, number>>;
  readonly texts: readonly TextItem[];
  readonly notes?: readonly NoteItem[];
  readonly pins?: readonly PinItem[];
  readonly [stat: string]: unknown;
}

/** 定義の質問ごとの集計（info は含めない）。`oshiete collect` と同じ集計に、scale・number の中央値を足して、平らにする */
export function aggregate(survey: Survey, docs: readonly LabeledDoc[]): readonly Aggregate[] {
  return tallyQuestions(survey, docs).questions.map((t) => {
    const { n, ...stats } = t.counts;
    const numeric = t.type === 'scale' || t.type === 'number';
    const values = numeric
      ? docs.flatMap(({ doc }) => {
          const e = doc.answers.find((a) => a.id === t.id);
          return e?.status === 'answered' && typeof e.value === 'number' ? [e.value] : [];
        })
      : [];
    // scale の集計には、最小・最大がない（number にはある）。答えられた値の範囲を足す
    const extent =
      t.type === 'scale'
        ? { min: values.length ? Math.min(...values) : null, max: values.length ? Math.max(...values) : null }
        : {};
    return {
      id: t.id,
      ...(t.section ? { section: t.section } : {}),
      type: t.type,
      question: t.question,
      n: typeof n === 'number' ? n : 0,
      statuses: t.statuses,
      ...stats,
      ...extent,
      ...(numeric ? { median: medianOf(values) } : {}),
      texts: t.texts,
      ...(t.notes ? { notes: t.notes } : {}),
      ...(t.pins ? { pins: t.pins } : {}),
    };
  });
}

// 複数の回答の集計（`collect`）。純粋：回答ファイルの中身（`AnswersDoc`）と、あれば定義を受けて、人数・平均・自由記述・回答者×質問の表を作る。
// 質問ごとの集計は shared（`tallyQuestions`。ホスト型の管理 API と共有）。ここは、回答者のラベル（ファイル名）と、表（CSV）を作る。
import path from 'node:path';
import {
  type AnswersDoc,
  type NoteItem,
  type PinItem,
  type QuestionTally,
  type Survey,
  tallyQuestions,
} from '../shared';

const oneLine = (s: unknown): string =>
  String(s ?? '')
    .replace(/\s*\n\s*/g, ' ')
    .trim();

export interface LoadedDoc {
  readonly file: string;
  readonly doc: AnswersDoc;
}

export interface RespondentInfo {
  readonly label: string;
  readonly file: string;
  readonly status: AnswersDoc['status'];
  readonly answered: number;
  readonly total: number;
  readonly updatedAt: string | null;
}

export interface Collected {
  readonly respondents: readonly RespondentInfo[];
  readonly questions: readonly QuestionTally[];
  readonly warnings: readonly string[];
  /** 回答者×質問の表（CSV の行。先頭は見出し） */
  readonly table: readonly (readonly string[])[];
}

/** 回答者のラベル（同じ名前は、番号で区別する） */
function respondentsOf(docs: readonly LoadedDoc[]): RespondentInfo[] {
  const used = new Map<string, number>();
  return docs.map(({ file, doc }) => {
    let label = doc.respondent?.name || path.basename(file).replace(/\.(md|json)$/i, '');
    const k = (used.get(label) ?? 0) + 1;
    used.set(label, k);
    if (k > 1) label += ` (${k})`;
    return {
      label,
      file,
      status: doc.status,
      answered: doc.progress.answered,
      total: doc.progress.total,
      updatedAt: doc.updatedAt ?? null,
    };
  });
}

const PASS_TEXT: Readonly<Record<string, string>> = {
  unknown: '（わからない）',
  declined: '（答えたくない）',
  partial: '（途中）',
};

/** compare：意見・ピンを、1 つのセルの文字にする */
function opinionCell(notes: readonly NoteItem[], pins: readonly PinItem[], who: string): string {
  const mine = [
    ...notes.filter((x) => x.respondent === who).map((x) => `${x.option.label}: ${oneLine(x.text)}`),
    ...pins.filter((x) => x.respondent === who).map((x) => `${x.where}（x ${x.x}%・y ${x.y}%）: ${oneLine(x.text)}`),
  ];
  return mine.join(' / ');
}

/** 集計する。docs は、同じアンケートの回答（呼ぶ側が絞る） */
export function collect(docs: readonly LoadedDoc[], survey: Survey | null): Collected {
  const respondents = respondentsOf(docs);
  const whoOf = docs.map((_, i) => respondents[i]?.label ?? '');
  const byId = docs.map(({ doc }) => new Map(doc.answers.map((e) => [e.id, e])));
  const { questions, warnings } = tallyQuestions(
    survey,
    docs.map(({ doc }, i) => ({ who: whoOf[i] ?? '', doc })),
  );

  // 回答者×質問の表
  const withComment = new Set(questions.filter((r) => r.texts.some((t) => t.kind === 'comment')).map((r) => r.id));
  const withOpinion = new Set(
    questions.filter((r) => (r.notes?.length ?? 0) + (r.pins?.length ?? 0) > 0).map((r) => r.id),
  );
  const header = ['回答者', 'ファイル', '状態'];
  for (const r of questions) {
    header.push(`${r.id}: ${r.question}`);
    if (withComment.has(r.id)) header.push(`${r.id}: 補足`);
    if (withOpinion.has(r.id)) header.push(`${r.id}: 意見・ピン`);
  }
  const table: string[][] = [header];
  docs.forEach(({ file, doc }, i) => {
    const who = whoOf[i] ?? '';
    const row = [who, path.basename(file), doc.status === 'complete' ? '完了' : '途中'];
    for (const r of questions) {
      const e = byId[i]?.get(r.id);
      let cell = '';
      if (e) {
        const pass = PASS_TEXT[e.status];
        if (pass && e.status !== 'partial') cell = pass;
        else if (e.text)
          cell = (e.status === 'partial' ? (PASS_TEXT.partial ?? '') : '') + String(e.text).replace(/\n/g, ' / ');
      }
      row.push(cell);
      if (withComment.has(r.id)) row.push(e?.comment ?? '');
      if (withOpinion.has(r.id)) row.push(opinionCell(r.notes ?? [], r.pins ?? [], who));
    }
    table.push(row);
  });
  return { respondents, questions, warnings, table };
}

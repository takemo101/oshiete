// 全員分の表（CSV）：1 行が 1 人。`rid`・`status`・`submittedAt`・質問ごとの列（見出しは、質問の `id`。1 行目だけ）。
// セルは、回答の文字（`answers[].text`）。「わからない」「答えたくない」は、空と区別できるよう、印を書く。数式の無害化は `encodeCsv`。
import { type AnswersDoc, encodeCsv } from '../answers';
import { isAnswerable, type Survey } from '../survey';

export interface TableRow {
  readonly rid: string;
  readonly status: 'submitted' | 'partial';
  readonly submittedAt: string | null;
  readonly doc: AnswersDoc;
}

const PASS_TEXT: Readonly<Record<string, string>> = { unknown: '（わからない）', declined: '（答えたくない）' };

export function tableCsv(survey: Survey, rows: readonly TableRow[]): string {
  const ids = survey.questions.filter(isAnswerable).map((q) => q.id);
  const table: string[][] = [['rid', 'status', 'submittedAt', ...ids]];
  for (const row of rows) {
    const byId = new Map(row.doc.answers.map((e) => [e.id, e]));
    table.push([
      row.rid,
      row.status,
      row.submittedAt ?? '',
      ...ids.map((id) => {
        const e = byId.get(id);
        return e === undefined ? '' : (e.text ?? PASS_TEXT[e.status] ?? '');
      }),
    ]);
  }
  return encodeCsv(table);
}

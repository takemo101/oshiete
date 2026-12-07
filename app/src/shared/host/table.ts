// 全員分の表（CSV）：1 行が 1 人。`rid`（招待のアンケートは、続けて `名前`）・`status`・`submittedAt`・質問ごとの列（見出しは、質問の `id`。1 行目だけ）。
// セルは、回答の文字（`answers[].text`）。「わからない」「答えたくない」は、空と区別できるよう、印を書く。数式の無害化は `encodeCsv`。
import { type AnswersDoc, encodeCsv } from '../answers';
import { isAnswerable, type Survey } from '../survey';

export interface TableRow {
  readonly rid: string;
  /** 招待者の名前（招待のアンケートだけ） */
  readonly name?: string;
  readonly status: 'submitted' | 'partial';
  readonly submittedAt: string | null;
  readonly doc: AnswersDoc;
}

const PASS_TEXT: Readonly<Record<string, string>> = { unknown: '（わからない）', declined: '（答えたくない）' };

/** `named`：招待のアンケート（記名）。`rid` の次に、`名前` の列を足す */
export function tableCsv(survey: Survey, rows: readonly TableRow[], opts: { readonly named?: boolean } = {}): string {
  const ids = survey.questions.filter(isAnswerable).map((q) => q.id);
  const named = opts.named === true;
  const table: string[][] = [['rid', ...(named ? ['名前'] : []), 'status', 'submittedAt', ...ids]];
  for (const row of rows) {
    const byId = new Map(row.doc.answers.map((e) => [e.id, e]));
    table.push([
      row.rid,
      ...(named ? [row.name ?? ''] : []),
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

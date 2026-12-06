// 部屋の `ops` を、定義に合わせて、1 つずつ検査する（質問の id・型・値の形）。合わない op だけを捨てる（`rejected`）。
// 回答ファイルの検査（`parseAnswersDoc`）・種類ごとの `fits`（定義の更新のあとの引き継ぎと同じ判定）を使う。ここに、種類ごとの分岐を書かない。
import { ANSWERS_FORMAT, type AnswerEntry, parseAnswersDoc } from '../answers';
import { isAnswerable, kindOf, questionIndex, type Survey } from '../survey';
import type { RoomOp, RoomRejection } from './room';

/** 検査を通った変更。`entry: null`＝その質問の回答を消す */
export interface CheckedOp {
  readonly qid: string;
  readonly entry: AnswerEntry | null;
}

export interface CheckedOps {
  readonly accepted: readonly CheckedOp[];
  readonly rejected: readonly RoomRejection[];
}

const reject = (qid: string, reason: string): RoomRejection => ({ qid, reason });

export function checkOps(survey: Survey, ops: readonly RoomOp[]): CheckedOps {
  const questions = questionIndex(survey);
  const accepted: CheckedOp[] = [];
  const rejected: RoomRejection[] = [];
  for (const op of ops) {
    const q = questions.get(op.qid);
    if (q === undefined || !isAnswerable(q)) {
      rejected.push(reject(op.qid, '定義にない質問です'));
      continue;
    }
    if (op.entry === null) {
      accepted.push({ qid: q.id, entry: null });
      continue;
    }
    const doc = parseAnswersDoc({ format: ANSWERS_FORMAT, answers: [op.entry] });
    const [entry] = doc.ok ? doc.value.answers : [];
    if (entry === undefined) {
      rejected.push(reject(q.id, 'entry の形が、回答ではありません（id と type が必要です）'));
    } else if (entry.id !== q.id) {
      rejected.push(reject(q.id, 'entry の id が、qid と違います'));
    } else if (entry.type !== q.type) {
      rejected.push(reject(q.id, `質問の型（${q.type}）と、entry の型が違います`));
    } else if (entry.value !== undefined && !kindOf(q).fits(q, entry.value)) {
      rejected.push(reject(q.id, '値の形が、この質問に合いません'));
    } else {
      // 質問文は、定義のものにそろえる（画面から来た文を、そのまま配らない）
      accepted.push({ qid: q.id, entry: { ...entry, question: q.title } });
    }
  }
  return { accepted, rejected };
}

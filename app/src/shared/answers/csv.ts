import type { Survey } from '../survey/types';
import type { AnswerEntry, AnswersDoc } from './types';

/**
 * 表計算が、セルを数式として実行するのを防ぐ（CSV インジェクション）。`=` `+` `@` タブ CR・`-` で始まる文字の前に `'` を付ける。
 * 数（`-5`・`-3.2`）と、電話番号の形（`+81 3-1234-5678`）は、そのまま（回答の意味を変えないため）。
 */
const FORMULA_START = /^(?:[=@\t\r]|\+(?![\d\s().-]+$)|-(?!\d+(?:\.\d+)?$))/;
const neutralize = (s: string): string => (FORMULA_START.test(s) ? `'${s}` : s);

const csvCell = (raw: string): string => {
  const s = neutralize(raw);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** UTF-8 BOM・CRLF の CSV（Excel で開ける）。`,` `"` 改行を含むセルは、`"` で囲む。数式に見えるセルは、無害化する */
export const encodeCsv = (rows: readonly (readonly string[])[]): string =>
  `\ufeff${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

const oneLine = (s: string): string => s.replace(/\r?\n/g, ' / ');

/** compare：案ごとの意見。「案 A：意見 / 案 B：意見」（案の名前は、定義があれば名前・なければ id） */
function optionNotes(e: AnswerEntry, labelOf: (id: string) => string): string {
  return Object.entries(e.notes ?? {})
    .map(([opt, text]) => `${labelOf(opt)}：${oneLine(text)}`)
    .join(' / ');
}

/** compare：ピン付きコメント。「#1 案 A・画像 2（左 62.5%・上 18%）：本文 / #2 …」 */
function pinList(e: AnswerEntry): string {
  return (e.pins ?? []).map((p, i) => `#${i + 1} ${p.where}（左 ${p.x}%・上 ${p.y}%）：${oneLine(p.text)}`).join(' / ');
}

/**
 * UTF-8 BOM・CRLF の CSV（Excel で開ける）。1 質問 1 行。
 * 列：id・section・question・status・answer・comment ＋ **option_notes**（compare の案ごとの意見）・**pins**（compare のピン付きコメント）。
 * 案の名前を出すには、定義（survey）を渡す（無ければ、案の id）。
 */
export function toCSV(doc: AnswersDoc, survey?: Survey): string {
  const labels = new Map<string, string>();
  for (const q of survey?.questions ?? []) {
    if (q.type === 'compare') for (const o of q.options) labels.set(`${q.id}/${o.id}`, o.label);
  }
  const rows = [['id', 'section', 'question', 'status', 'answer', 'comment', 'option_notes', 'pins']];
  for (const e of doc.answers) {
    rows.push([
      e.id,
      e.section ?? '',
      e.question,
      e.status,
      e.text ? oneLine(e.text) : '',
      e.comment ?? '',
      optionNotes(e, (opt) => labels.get(`${e.id}/${opt}`) ?? opt),
      pinList(e),
    ]);
  }
  return encodeCsv(rows);
}

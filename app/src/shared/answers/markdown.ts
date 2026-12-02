// 回答ファイル（.md）。人が読める Markdown ＋ 末尾の読み戻し用 JSON。
// 「回答を文字にする」読み手が違うもの（確認画面・digest）とは、行の並びを共有しない（docs/design-principles.md の 6）。
import { kindOf } from '../survey/kinds';
import { questionIndex } from '../survey/questions';
import type { Survey } from '../survey/types';
import { quote } from './lines';
import type { AnswerEntry, AnswerStatus, AnswersDoc } from './types';

const STATUS_LABEL: Record<AnswerStatus, string> = {
  answered: '',
  unknown: '（わからない）',
  declined: '（答えたくない）',
  partial: '（途中）',
  unanswered: '（未回答）',
  skipped: '（回答条件に合わないため、表示されませんでした）',
};

const DATA_FENCE_INFO = 'json oshiete-answers';

/** 定義が手元にないときの、回答の行（文字だけ） */
const fallbackLines = (e: AnswerEntry): string[] => (e.text ?? '').split('\n').map((x) => `- ${x}`);

/**
 * 人が読める Markdown。質問文・選択肢（選ばなかったものも）・回答・補足が、そのまま読める。
 * `s` が無いとき（質問の定義が手元にない）は、回答の文字（text）だけで書く。
 */
export function toMarkdown(s: Survey | undefined, doc: AnswersDoc): string {
  const byId = s ? questionIndex(s) : undefined;
  const p = doc.progress;
  const L: string[] = [];
  L.push(`# ${doc.survey.title} — 回答`, '');
  L.push(`- アンケート: \`${doc.survey.id}\`${doc.survey.round > 1 ? `（第 ${doc.survey.round} 回）` : ''}`);
  if (doc.respondent) L.push(`- 回答者: ${doc.respondent.name}`);
  L.push(`- 状態: ${doc.status === 'complete' ? '完了' : '途中（一部だけの書き出し）'}`);
  L.push(
    `- 進み具合: 回答 ${p.answered}・わからない ${p.unknown}・答えたくない ${p.declined}・途中 ${p.partial}・未回答 ${p.unanswered}（全 ${p.total} 問）`,
  );
  L.push(`- 書き出し: ${doc.exportedAt}`);
  let section: string | undefined;
  doc.answers.forEach((e, i) => {
    if (e.section !== section) {
      section = e.section;
      if (section) L.push('', `## ${section}`);
    }
    L.push('', `### ${i + 1}. ${e.question}  \`${e.id}\``, '');
    const q = byId?.get(e.id);
    const answered = e.status === 'answered' || e.status === 'partial';
    const body = q ? kindOf(q).markdown(q, e) : null;
    if (body !== null || answered) {
      if (e.status === 'partial') L.push(e.invalid ? `（入力の誤り：${e.invalid}）` : '（途中の回答）', '');
      else if (!answered && STATUS_LABEL[e.status]) L.push(STATUS_LABEL[e.status], '');
      L.push(...(body ?? fallbackLines(e)));
    } else {
      L.push(STATUS_LABEL[e.status]);
    }
    if (e.comment) L.push('', ...quote(`補足: ${e.comment}`));
  });
  L.push('');
  return L.join('\n');
}

/**
 * 回答ファイル（.md）：読める Markdown ＋ 末尾に、読み戻し用の JSON（同じ回答）。
 * 1 つのファイルが、人にも AI にも読め、画面にも取り込める。
 */
export function toAnswersFile(s: Survey | undefined, doc: AnswersDoc): string {
  const json = JSON.stringify(doc, null, 2);
  let ticks = 3;
  for (const m of json.match(/`+/g) ?? []) ticks = Math.max(ticks, m.length + 1);
  const fence = '`'.repeat(ticks);
  return `${toMarkdown(s, doc)}\n---\n\n## 構造化データ\n\n上の回答と同じ内容の JSON です（oshiete が読み戻すためのもの。編集しないでください。上の読める部分だけを直しても、読み戻されません）。\n\n${fence}${DATA_FENCE_INFO}\n${json}\n${fence}\n`;
}

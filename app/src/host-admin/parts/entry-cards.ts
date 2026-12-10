// 回答 1 件の、質問ごとのカード（番号・題・状態のタグ・回答のビュー・補足）。節（section）ごとに、見出しを挟む。
// 見せ方は、shared の `entryViewOf`（質問の種類ごと）。定義が読めない・質問が見つからないときは、書き出された文字（`text`）を、そのまま出す。
import {
  type AnswerEntry,
  type AnswersDoc,
  type EntryTone,
  type EntryView,
  entryViewOf,
  STATUS_LABEL,
} from '../../shared/answers';
import type { Survey } from '../../shared/survey';
import { isAnswerable } from '../../shared/survey/kinds';
import { questionIndex } from '../../shared/survey/questions';
import { el } from '../element';
import { type IconName, icon } from '../icons';
import { quoteText, renderAnswerView } from './answer-view';

const CHIP: Readonly<Record<EntryTone, { readonly cls: string; readonly icon: IconName }>> = {
  ok: { cls: 'chip-ok', icon: 'check' },
  warn: { cls: 'chip-warn', icon: 'closed' },
  danger: { cls: 'chip-danger', icon: 'alert' },
  muted: { cls: 'chip-neutral', icon: 'dash' },
};

/** 定義がないとき（読めない・質問が見つからない）の見せ方：状態と、書き出された文字だけ */
function plainView(e: AnswerEntry): EntryView {
  const answered = e.status === 'answered' || e.status === 'partial';
  const invalid = e.status === 'partial' && e.invalid !== undefined;
  return {
    id: e.id,
    status: e.status,
    statusLabel: invalid ? '入力の誤り' : STATUS_LABEL[e.status],
    tone: invalid ? 'danger' : e.status === 'answered' ? 'ok' : e.status === 'partial' ? 'warn' : 'muted',
    body: answered && e.text ? { kind: 'quote', text: e.text } : null,
    comment: e.comment,
    problem: e.status === 'partial' ? e.invalid : undefined,
  };
}

function card(entry: AnswerEntry, view: EntryView, number: number | undefined): HTMLElement {
  const chip = CHIP[view.tone];
  return el(
    'section',
    { class: `answer-card tone-${view.tone}`, 'data-question': entry.id },
    el(
      'div',
      { class: 'answer-head' },
      el(
        'h4',
        { class: 'answer-title' },
        number !== undefined && el('span', { class: 'qnum num', 'aria-hidden': 'true' }, String(number)),
        entry.question !== '' ? entry.question : entry.id,
      ),
      el('span', { class: `chip ${chip.cls}` }, icon(chip.icon, 14), view.statusLabel),
    ),
    view.body !== null && renderAnswerView(view.body),
    view.problem !== undefined &&
      view.problem !== '' &&
      el('p', { class: 'av-problem' }, icon('alert', 16), el('span', {}, `理由：${view.problem}`)),
    view.comment !== undefined &&
      view.comment !== '' &&
      el('div', { class: 'av-other' }, el('span', { class: 'tag' }, '補足'), quoteText(view.comment)),
  );
}

/** 質問ごとのカードの並び。`survey` がなければ（読めなければ）、回答ファイルにある質問の題と文字だけで出す */
export function entryCards(survey: Survey | undefined, doc: AnswersDoc): HTMLElement {
  const questions = survey === undefined ? undefined : questionIndex(survey);
  const numbers = new Map<string, number>();
  if (survey !== undefined) {
    let n = 0;
    for (const q of survey.questions) if (isAnswerable(q)) numbers.set(q.id, ++n);
  }
  const out: HTMLElement[] = [];
  let section: string | undefined;
  for (const entry of doc.answers) {
    const q = questions?.get(entry.id);
    if (q !== undefined && !isAnswerable(q)) continue; // 説明のブロック（質問ではない）
    if (entry.section !== undefined && entry.section !== '' && entry.section !== section) {
      out.push(el('p', { class: 'section-title' }, entry.section));
    }
    section = entry.section;
    out.push(card(entry, q === undefined ? plainView(entry) : entryViewOf(q, entry), numbers.get(entry.id)));
  }
  return el('div', { class: 'answer-cards' }, ...out);
}

/** 一覧の 1 行に添える抜粋：自由記述（quote）を、まず探す。なければ、最初に答えた質問の文字。空白は、1 つにまとめる */
export function summaryOf(survey: Survey | undefined, doc: AnswersDoc): { title: string; text: string } | undefined {
  const questions = survey === undefined ? undefined : questionIndex(survey);
  const answered = doc.answers.filter((e) => e.status === 'answered' && e.text !== undefined && e.text !== '');
  const free = answered.find((e) => {
    const q = questions?.get(e.id);
    return q === undefined ? e.type === 'text' : entryViewOf(q, e).body?.kind === 'quote';
  });
  const pick = free ?? answered[0];
  return pick === undefined ? undefined : { title: pick.question, text: (pick.text ?? '').replace(/\s+/g, ' ').trim() };
}

// 回答の一覧と、1 件の回答（読める文字で）。削除は、確認してから。
import type { DocAnswer, ResponseRow } from '../api';
import type { AdminContext } from '../context';
import { agoLabel, formatDateTime } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { answerStatusLabel, contributorsLabel, isCollaborative, isInvite } from '../labels';
import { confirmPanel } from '../parts/confirm-panel';
import { emptyState } from '../parts/empty-state';
import { failurePanel, firstFailure } from '../parts/failure-banner';
import { skeleton } from '../parts/loading';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

const statusChip = (r: ResponseRow): HTMLElement =>
  r.status === 'submitted'
    ? el('span', { class: 'chip chip-ok' }, icon('check', 14), '提出済み')
    : el('span', { class: 'chip chip-warn' }, icon('closed', 14), '途中');

/** 一覧の 1 行に添える、最初の自由記述の抜粋 */
function snippetOf(row: ResponseRow): string | undefined {
  return row.doc.answers.find((a) => a.status === 'answered' && a.text !== '')?.text.replace(/\s+/g, ' ');
}

function answerItem(a: DocAnswer): HTMLElement {
  const answered = a.status === 'answered' && a.text !== '';
  const extra: Node[] = [];
  if (a.other !== undefined && a.other !== '')
    extra.push(el('p', { class: 'qa-extra' }, el('span', { class: 'tag' }, '「その他」'), a.other));
  if (a.comment !== undefined && a.comment !== '')
    extra.push(el('p', { class: 'qa-extra' }, el('span', { class: 'tag' }, '補足'), a.comment));
  for (const n of a.notes)
    extra.push(el('p', { class: 'qa-extra' }, el('span', { class: 'tag' }, `意見（${n.option}）`), n.text));
  for (const p of a.pins)
    extra.push(
      el(
        'p',
        { class: 'qa-extra' },
        el('span', { class: 'tag' }, p.where === '' ? 'ピン' : `ピン（${p.where}）`),
        p.text,
      ),
    );
  return el(
    'div',
    { class: 'qa' },
    el('dt', {}, a.section !== undefined && el('span', { class: 'qa-section' }, a.section), a.question),
    el(
      'dd',
      {},
      el(
        'p',
        { class: answered ? 'qa-answer' : 'qa-answer is-none' },
        answered ? a.text : a.text !== '' ? `${answerStatusLabel(a.status)}：${a.text}` : answerStatusLabel(a.status),
      ),
      ...extra,
    ),
  );
}

/** 1 件の回答（回答の中身は、回答者のデータ：すべて文字として出す） */
export function renderResponseDetail(row: ResponseRow, remove: () => void): HTMLElement {
  const contributors = contributorsLabel(row.contributors);
  const answered = row.doc.answers.filter((a) => a.status === 'answered').length;
  return el(
    'section',
    { class: 'card' },
    el(
      'p',
      { class: 'meta' },
      statusChip(row),
      el('span', { class: 'meta-item num' }, `更新 ${formatDateTime(row.updatedAt)}`),
      row.submittedAt !== null && el('span', { class: 'meta-item num' }, `提出 ${formatDateTime(row.submittedAt)}`),
      el('span', { class: 'meta-item num' }, `${answered} / ${row.doc.answers.length} 問に回答`),
      contributors !== '' && el('span', { class: 'meta-item' }, contributors),
      row.doc.respondentName !== undefined &&
        el('span', { class: 'meta-item' }, `回答者の名前（本人の入力）：${row.doc.respondentName}`),
    ),
    el('dl', { class: 'qas' }, ...row.doc.answers.map(answerItem)),
    el(
      'div',
      { class: 'actions' },
      on(
        el('button', { type: 'button', class: 'btn outline danger-outline' }, icon('trash', 16), 'この回答を削除'),
        'click',
        remove,
      ),
    ),
  );
}

export async function mountResponses(
  host: HTMLElement,
  ctx: AdminContext,
  id: string,
  rid: string | undefined,
): Promise<void> {
  host.replaceChildren(el('h2', { class: 'page-title', tabindex: '-1' }, '回答一覧'), skeleton(3));
  const retry = (): void => void mountResponses(host, ctx, id, rid);
  const [list, responses] = await Promise.all([ctx.client.listSurveys(), ctx.client.responses(id)]);
  if (!list.ok) return host.replaceChildren(failurePanel(firstFailure(list.errors), retry));
  const summary = list.value.find((s) => s.id === id);
  const collaborative = summary !== undefined && isCollaborative(summary);
  const header = surveyHeader(id, summary, 'responses', ctx);
  if (!responses.ok) return host.replaceChildren(header, failurePanel(firstFailure(responses.errors), retry));
  const rows = responses.value;
  const panelHost = el('div', { class: 'stack-sm' });

  /** 回答の呼び名：招待は、招待した名前（記名）。それ以外は、匿名の ID */
  const nameOf = (row: ResponseRow): string => row.name ?? row.rid;
  const askDelete = (row: ResponseRow): void => {
    panelHost.replaceChildren(
      confirmPanel({
        heading: collaborative ? '共同回答を削除する' : `回答 ${nameOf(row)} を削除する`,
        warning: collaborative
          ? 'みんなで書いた共同回答を削除します。元に戻せません。'
          : 'この回答を削除します。元に戻せません。',
        expected: undefined,
        actionLabel: '削除する',
        run: () => ctx.client.deleteResponse(id, row.rid),
        done: () =>
          ctx.navigate(
            { kind: 'responses', id },
            collaborative ? '共同回答を削除しました。' : `回答 ${nameOf(row)} を削除しました。`,
          ),
        cancel: () => panelHost.replaceChildren(),
      }),
    );
    panelHost.querySelector<HTMLElement>('button')?.focus();
  };

  if (rid !== undefined) {
    const row = rows.find((r) => r.rid === rid);
    const detail =
      row === undefined
        ? emptyState('この回答は、見つかりません', '削除されたかもしれません。')
        : renderResponseDetail(row, () => askDelete(row));
    host.replaceChildren(
      header,
      el(
        'p',
        { class: 'crumb-back' },
        el('a', { href: hrefOf({ kind: 'responses', id }) }, icon('back', 16), '回答の一覧'),
      ),
      el(
        'h3',
        { class: 'detail-title' },
        collaborative ? '共同回答' : row?.name !== undefined ? `${row.name} さんの回答` : `回答 ${rid}`,
      ),
      panelHost,
      detail,
    );
    return;
  }

  const rowOf = (row: ResponseRow): HTMLElement => {
    const snippet = snippetOf(row);
    const contributors = contributorsLabel(row.contributors);
    return el(
      'li',
      { class: 'card response-row' },
      el(
        'div',
        { class: 'response-main' },
        el(
          'p',
          { class: 'response-head' },
          collaborative
            ? el('strong', { class: 'response-id' }, '共同回答')
            : row.name !== undefined
              ? el('strong', { class: 'response-id' }, row.name)
              : el('code', { class: 'code response-id' }, row.rid),
          statusChip(row),
          el('span', { class: 'muted num' }, agoLabel(row.updatedAt)),
        ),
        contributors !== '' && el('p', { class: 'muted' }, contributors),
        snippet !== undefined && el('p', { class: 'snippet' }, snippet),
      ),
      el(
        'div',
        { class: 'response-actions' },
        el('a', { class: 'btn outline sm', href: hrefOf({ kind: 'response', id, rid: row.rid }) }, '見る'),
        on(
          el('button', { type: 'button', class: 'btn ghost sm danger-text' }, icon('trash', 16), '削除'),
          'click',
          () => askDelete(row),
        ),
      ),
    );
  };
  const listNode =
    rows.length === 0
      ? emptyState(
          'まだ、回答がありません',
          summary !== undefined && isInvite(summary)
            ? '招待した人が提出すると、名前つきで、ここに並びます。'
            : '回答者に URL とパスワードを伝えると、ここに並びます。',
        )
      : el('ul', { class: 'stack-list' }, ...rows.map(rowOf));
  host.replaceChildren(header, panelHost, listNode);
}

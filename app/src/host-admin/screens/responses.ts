// 回答の一覧と、1 件の回答（読める文字で）。削除は、確認してから。
import type { DocAnswer, ResponseRow } from '../api';
import type { AdminContext } from '../context';
import { formatDateTime } from '../datetime';
import { el, on } from '../element';
import { answerStatusLabel } from '../labels';
import { confirmPanel } from '../parts/confirm-panel';
import { failureBanner, firstFailure, loadingNote } from '../parts/failure-banner';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

const statusText = (r: ResponseRow): string => (r.status === 'submitted' ? '提出済み' : '途中');
const statusBadge = (r: ResponseRow): HTMLElement =>
  el('span', { class: `badge badge-${r.status === 'submitted' ? 'ok' : 'warn'}` }, statusText(r));

function answerItem(a: DocAnswer): HTMLElement {
  const extra: Node[] = [];
  if (a.other !== undefined && a.other !== '')
    extra.push(el('p', { class: 'text' }, el('span', { class: 'tag' }, '「その他」'), a.other));
  if (a.comment !== undefined && a.comment !== '')
    extra.push(el('p', { class: 'text' }, el('span', { class: 'tag' }, '補足'), a.comment));
  for (const n of a.notes)
    extra.push(el('p', { class: 'text' }, el('span', { class: 'tag' }, `意見（${n.option}）`), n.text));
  for (const p of a.pins)
    extra.push(
      el('p', { class: 'text' }, el('span', { class: 'tag' }, p.where === '' ? 'ピン' : `ピン（${p.where}）`), p.text),
    );
  const answered = a.status === 'answered' && a.text !== '';
  return el(
    'div',
    { class: 'answer' },
    el('dt', {}, a.section !== undefined && el('span', { class: 'row-meta block' }, a.section), a.question),
    el(
      'dd',
      {},
      el(
        'p',
        { class: answered ? 'text' : 'text muted' },
        answered ? a.text : a.text !== '' ? `${answerStatusLabel(a.status)}：${a.text}` : answerStatusLabel(a.status),
      ),
      ...extra,
    ),
  );
}

/** 1 件の回答（回答の中身は、回答者のデータ：すべて文字として出す） */
export function renderResponseDetail(row: ResponseRow, remove: () => void): HTMLElement {
  return el(
    'section',
    { class: 'card' },
    el(
      'p',
      { class: 'row-meta' },
      statusBadge(row),
      ` ・ 更新 ${formatDateTime(row.updatedAt)}`,
      row.submittedAt !== null && ` ・ 提出 ${formatDateTime(row.submittedAt)}`,
      row.doc.respondentName !== undefined && ` ・ 回答者の名前（本人の入力）：${row.doc.respondentName}`,
    ),
    el('dl', { class: 'answers' }, ...row.doc.answers.map(answerItem)),
    el(
      'div',
      { class: 'actions' },
      on(el('button', { type: 'button', class: 'btn outline sm danger-outline' }, 'この回答を削除'), 'click', remove),
    ),
  );
}

export async function mountResponses(
  host: HTMLElement,
  ctx: AdminContext,
  id: string,
  rid: string | undefined,
): Promise<void> {
  host.replaceChildren(el('h2', { tabindex: '-1' }, '回答一覧'), loadingNote());
  const [list, responses] = await Promise.all([ctx.client.listSurveys(), ctx.client.responses(id)]);
  if (!list.ok) return host.replaceChildren(failureBanner(firstFailure(list.errors)));
  const header = surveyHeader(
    id,
    list.value.find((s) => s.id === id),
    'responses',
    ctx,
  );
  if (!responses.ok) return host.replaceChildren(header, failureBanner(firstFailure(responses.errors)));
  const rows = responses.value;
  const panelHost = el('div', { class: 'notices' });

  const askDelete = (row: ResponseRow): void => {
    panelHost.replaceChildren(
      confirmPanel({
        heading: `回答 ${row.rid} を削除する`,
        warning: 'この回答を削除します。元に戻せません。',
        expected: undefined,
        actionLabel: '削除する',
        run: () => ctx.client.deleteResponse(id, row.rid),
        done: () => ctx.navigate({ kind: 'responses', id }, `回答 ${row.rid} を削除しました。`),
        cancel: () => panelHost.replaceChildren(),
      }),
    );
    panelHost.querySelector<HTMLElement>('button')?.focus();
  };

  if (rid !== undefined) {
    const row = rows.find((r) => r.rid === rid);
    host.replaceChildren(
      header,
      el('p', { class: 'crumb' }, el('a', { href: hrefOf({ kind: 'responses', id }) }, '← 回答の一覧')),
      el('h3', {}, `回答 ${rid}`),
      panelHost,
      row === undefined
        ? el('p', { class: 'empty' }, 'この回答は、見つかりません（削除されたかもしれません）。')
        : renderResponseDetail(row, () => askDelete(row)),
    );
    return;
  }

  const table =
    rows.length === 0
      ? el('p', { class: 'empty' }, 'まだ、回答がありません。')
      : el(
          'table',
          { class: 'table' },
          el('caption', { class: 'sr-only' }, '回答の一覧'),
          el('thead', {}, el('tr', {}, ...['回答', '状態', '更新', '操作'].map((h) => el('th', { scope: 'col' }, h)))),
          el(
            'tbody',
            {},
            ...rows.map((row) =>
              el(
                'tr',
                { class: 'row' },
                el('td', { 'data-label': '回答' }, el('code', { class: 'code' }, row.rid)),
                el('td', { 'data-label': '状態' }, statusBadge(row)),
                el('td', { 'data-label': '更新', class: 'num' }, formatDateTime(row.updatedAt)),
                el(
                  'td',
                  { class: 'actions-cell' },
                  el(
                    'div',
                    { class: 'actions' },
                    el('a', { class: 'btn outline sm', href: hrefOf({ kind: 'response', id, rid: row.rid }) }, '見る'),
                    on(
                      el(
                        'button',
                        { type: 'button', class: 'btn outline sm danger-outline', 'data-rid': row.rid },
                        '削除',
                      ),
                      'click',
                      () => askDelete(row),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
  host.replaceChildren(header, panelHost, table);
}

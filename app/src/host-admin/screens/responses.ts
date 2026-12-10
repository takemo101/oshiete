// 回答の一覧と、1 件の回答（モーダル：質問ごとのカード）。削除は、確認してから。
// 1 件の回答の URL（`#/s/<id>/responses/<rid>`）は、一覧の上に、詳細のモーダルを開く（そのまま共有・再読み込みできる）。
import type { ResponseRow } from '../api/responses';
import type { AdminContext } from '../context';
import { agoLabel } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { canImportAnswers, contributorsLabel, isCollaborative, isImportedResponse, isInvite } from '../labels';
import { openConfirm } from '../parts/confirm-modal';
import { emptyState } from '../parts/empty-state';
import { summaryOf } from '../parts/entry-cards';
import { failurePanel, firstFailure } from '../parts/failure-banner';
import { openImportModal } from '../parts/import-modal';
import { skeleton } from '../parts/loading';
import { openResponseModal, responseStatusChip } from '../parts/response-modal';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

/** 回答ファイルから取り込んだ回答の印 */
const importedChip = (row: ResponseRow): HTMLElement | false =>
  isImportedResponse(row.rid) && el('span', { class: 'chip chip-neutral' }, icon('file', 14), '取り込み');

/** 共同回答は、管理画面から消せない（部屋のリセットは、作っていない。`DELETE …/responses/room` は `response-not-found`） */
const ROOM_KEEP_NOTE = '共同回答は、管理画面から削除できません。やり直すときは、新しい ID で、公開し直してください。';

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
  const { rows, survey } = responses.value;

  /** 回答の呼び名：招待は、招待した名前（記名）。それ以外は、匿名の ID */
  const nameOf = (row: ResponseRow): string => row.name ?? row.rid;
  const askDelete = (row: ResponseRow, opener: () => HTMLElement | null | undefined): void =>
    openConfirm({
      heading: `回答 ${nameOf(row)} を削除する`,
      warning: 'この回答を削除します。元に戻せません。',
      expected: undefined,
      actionLabel: '削除する',
      run: () => ctx.client.deleteResponse(id, row.rid),
      done: () => ctx.navigate({ kind: 'responses', id }, `回答 ${nameOf(row)} を削除しました。`),
      host,
      opener,
    });

  const openDetail = (openRid: string): void => {
    openResponseModal({
      host,
      survey,
      rows,
      rid: openRid,
      collaborative,
      opener: (r) => host.querySelector<HTMLElement>(`a[href="${hrefOf({ kind: 'response', id, rid: r })}"]`),
      // 見ている回答に、URL を合わせる（描き直さない）。閉じたら、一覧の URL に戻す
      onRoute: (r) => ctx.replaceRoute(r === undefined ? { kind: 'responses', id } : { kind: 'response', id, rid: r }),
      askDelete,
      keepNote: ROOM_KEEP_NOTE,
    });
  };

  const rowOf = (row: ResponseRow): HTMLElement => {
    const snippet = summaryOf(survey, row.doc);
    const answered = row.doc.answers.filter((a) => a.status === 'answered').length;
    const contributors = contributorsLabel(row.contributors);
    const deleteButton = el('button', { type: 'button', class: 'btn ghost sm danger-text' }, icon('trash', 16), '削除');
    on(deleteButton, 'click', () => askDelete(row, () => deleteButton));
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
          responseStatusChip(row),
          importedChip(row),
          el('span', { class: 'muted num' }, `${answered} / ${row.doc.answers.length} 問`),
          el('span', { class: 'muted num' }, agoLabel(row.updatedAt)),
        ),
        contributors !== '' && el('p', { class: 'muted' }, contributors),
        snippet !== undefined &&
          el('p', { class: 'snippet' }, el('span', { class: 'snippet-title' }, `${snippet.title}：`), snippet.text),
      ),
      el(
        'div',
        { class: 'response-actions' },
        el('a', { class: 'btn outline sm', href: hrefOf({ kind: 'response', id, rid: row.rid }) }, '見る'),
        !collaborative && deleteButton,
      ),
    );
  };
  const importRow = (): HTMLElement | undefined => {
    if (summary === undefined) return undefined;
    if (!canImportAnswers(summary)) {
      return el(
        'p',
        { class: 'muted import-note' },
        isInvite(summary)
          ? '招待のアンケートには、回答ファイルを取り込めません。回答は、招待した本人の URL から、記名で集まります。'
          : `共同回答には、管理画面から回答ファイルを取り込めません。共有の回答は、回答者の画面から読み込みます。${ROOM_KEEP_NOTE}`,
      );
    }
    const button = el(
      'button',
      { type: 'button', class: 'btn outline import-button' },
      icon('upload', 18),
      '回答ファイルを取り込む',
    );
    on(button, 'click', () =>
      openImportModal({
        ctx,
        host,
        surveyId: id,
        opener: () => host.querySelector<HTMLElement>('.import-button'),
        done: (message) => ctx.navigate({ kind: 'responses', id }, message),
      }),
    );
    return el(
      'div',
      { class: 'page-head' },
      el('p', { class: 'muted import-note' }, '回答ファイル（.md・.json）を、匿名の回答として足せます。'),
      button,
    );
  };
  const listNode =
    rows.length === 0
      ? emptyState(
          'まだ、回答がありません',
          summary !== undefined && isInvite(summary)
            ? '招待した人が提出すると、名前つきで、ここに並びます。'
            : summary?.hasPassword === false
              ? '回答者に URL を伝えると、ここに並びます。'
              : '回答者に URL とパスワードを伝えると、ここに並びます。',
        )
      : el('ul', { class: 'stack-list' }, ...rows.map(rowOf));
  const importNode = importRow();
  const missing =
    rid !== undefined && !rows.some((r) => r.rid === rid)
      ? emptyState('この回答は、見つかりません', '削除されたかもしれません。')
      : undefined;
  host.replaceChildren(
    header,
    ...(missing === undefined ? [] : [missing]),
    ...(importNode === undefined ? [] : [importNode]),
    listNode,
  );
  if (rid !== undefined && missing === undefined) openDetail(rid);
}

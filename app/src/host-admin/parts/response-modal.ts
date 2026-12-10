// 回答 1 件の詳細（モーダル。大きめ：lg。土台は parts/modal.ts）。
// 上：回答者・状態・時刻。本文：質問ごとのカード（parts/entry-cards.ts）。下：前の回答・次の回答（←→ のキーでも）・この回答を削除・閉じる。
// 前後に移るときは、同じダイアログの中身を差し替える（閉じない）。URL は、`onRoute` で、いまの回答に合わせる。

import { invariant } from '../../shared/result';
import type { Survey } from '../../shared/survey';
import type { ResponseRow } from '../api/responses';
import { agoLabel, formatDateTime } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { contributorsLabel, isImportedResponse } from '../labels';
import { entryCards } from './entry-cards';
import { type Modal, openModal } from './modal';

export interface ResponseModalDeps {
  readonly host: HTMLElement;
  readonly survey: Survey | undefined;
  readonly rows: readonly ResponseRow[];
  /** 最初に開く回答の rid */
  readonly rid: string;
  readonly collaborative: boolean;
  /** 閉じたあとに、フォーカスを戻す先（その回答の一覧の行の「見る」） */
  readonly opener: (rid: string) => HTMLElement | null | undefined;
  /** 見ている回答が変わった・閉じた（URL を合わせる）。閉じたときは `undefined` */
  readonly onRoute: (rid: string | undefined) => void;
  /** 削除の確認を出す（`opener` は、確認を閉じたあとに戻す先） */
  readonly askDelete: (row: ResponseRow, opener: () => HTMLElement | null | undefined) => void;
  /** 共同回答など、削除できないときの理由 */
  readonly keepNote: string;
}

export const responseStatusChip = (r: ResponseRow): HTMLElement =>
  r.status === 'submitted'
    ? el('span', { class: 'chip chip-ok' }, icon('check', 14), '提出済み')
    : el('span', { class: 'chip chip-warn' }, icon('closed', 14), '途中');

/** 回答の呼び名：共同回答・招待した名前（記名）・匿名の ID */
export function responseTitle(row: ResponseRow, collaborative: boolean): string {
  return collaborative ? '共同回答' : row.name !== undefined ? `${row.name} さんの回答` : `回答 ${row.rid}`;
}

function metaOf(row: ResponseRow): HTMLElement {
  const contributors = contributorsLabel(row.contributors);
  const answered = row.doc.answers.filter((a) => a.status === 'answered').length;
  const respondent = row.doc.respondent?.name;
  return el(
    'p',
    { class: 'meta response-meta' },
    responseStatusChip(row),
    isImportedResponse(row.rid) && el('span', { class: 'chip chip-neutral' }, icon('file', 14), '取り込み'),
    el('span', { class: 'meta-item num' }, `更新 ${formatDateTime(row.updatedAt)}（${agoLabel(row.updatedAt)}）`),
    row.submittedAt !== null && el('span', { class: 'meta-item num' }, `提出 ${formatDateTime(row.submittedAt)}`),
    el('span', { class: 'meta-item num' }, `${answered} / ${row.doc.answers.length} 問に回答`),
    contributors !== '' && el('span', { class: 'meta-item' }, contributors),
    respondent !== undefined && el('span', { class: 'meta-item' }, `回答者の名前（本人の入力）：${respondent}`),
  );
}

export function openResponseModal(deps: ResponseModalDeps): Modal {
  const { rows } = deps;
  let index = Math.max(
    0,
    rows.findIndex((r) => r.rid === deps.rid),
  );
  const current = (): ResponseRow => {
    const row = rows[index];
    invariant(row !== undefined, '開く回答が、一覧にある');
    return row;
  };
  const modal = openModal({ host: deps.host, opener: () => deps.opener(current().rid) });

  const close = (): void => {
    deps.onRoute(undefined);
    modal.close();
  };
  const move = (delta: number): void => {
    const next = index + delta;
    if (next < 0 || next >= rows.length) return;
    index = next;
    deps.onRoute(current().rid);
    // 押したボタンは、描き直されて消える：同じ向きのボタンに、フォーカスを戻す（端なら、閉じる）
    render(delta < 0 ? 'prev' : 'next');
  };

  function render(focus: 'prev' | 'next' | 'close'): void {
    const row = current();
    const prev = on(
      el(
        'button',
        {
          type: 'button',
          class: 'btn outline',
          'aria-keyshortcuts': 'ArrowLeft',
          disabled: index === 0 ? true : undefined,
        },
        icon('back', 16),
        '前の回答',
      ),
      'click',
      () => move(-1),
    );
    const next = on(
      el(
        'button',
        {
          type: 'button',
          class: 'btn outline',
          'aria-keyshortcuts': 'ArrowRight',
          disabled: index === rows.length - 1 ? true : undefined,
        },
        '次の回答',
        icon('chevron', 16),
      ),
      'click',
      () => move(1),
    );
    const closeButton = on(el('button', { type: 'button', class: 'btn primary' }, '閉じる'), 'click', close);
    const remove = on(
      el('button', { type: 'button', class: 'btn outline danger-outline' }, icon('trash', 16), 'この回答を削除'),
      'click',
      () => deps.askDelete(row, () => modal.dialog.querySelector<HTMLElement>('.danger-outline')),
    );
    modal.show({
      heading: responseTitle(row, deps.collaborative),
      size: 'lg',
      mark: 'file',
      tone: 'neutral',
      body: [
        metaOf(row),
        deps.survey === undefined &&
          el('p', { class: 'muted' }, 'アンケートの定義を読めなかったため、回答を、書き出された文字で表示しています。'),
        entryCards(deps.survey, row.doc),
      ].filter((n): n is HTMLElement => n !== false),
      foot: [
        el(
          'div',
          { class: 'sm-actions response-foot' },
          el(
            'div',
            { class: 'response-nav' },
            prev,
            el('span', { class: 'muted num', role: 'status' }, `${index + 1} / ${rows.length}`),
            next,
          ),
          el(
            'div',
            { class: 'response-end' },
            deps.collaborative ? el('p', { class: 'muted' }, deps.keepNote) : remove,
            closeButton,
          ),
        ),
      ],
      onDismiss: close,
      initialFocus: () =>
        focus === 'prev' && !prev.disabled ? prev : focus === 'next' && !next.disabled ? next : closeButton,
    });
  }

  on(modal.dialog, 'keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowLeft') move(-1);
    else if (event.key === 'ArrowRight') move(1);
  });
  render('close');
  return modal;
}

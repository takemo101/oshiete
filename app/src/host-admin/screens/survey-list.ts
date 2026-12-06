// 一覧：状態・人数・締め切り。公開の状態・パスワード・削除は、行の下に出す小さな欄で行う。
import type { SurveySummary } from '../api';
import type { AdminContext } from '../context';
import { formatDateTime } from '../datetime';
import { el, on } from '../element';
import { shareLabel, statusLabel } from '../labels';
import { confirmPanel } from '../parts/confirm-panel';
import { failureBanner, firstFailure, loadingNote } from '../parts/failure-banner';
import { passwordPanel } from '../parts/password-panel';
import { renderSecretNotice } from '../parts/secret-notice';
import { statusPanel } from '../parts/status-panel';
import { hrefOf } from '../route';

type PanelKind = 'status' | 'password' | 'delete';
const COLUMNS = 6;

export function statusBadge(survey: SurveySummary): HTMLElement {
  const label = statusLabel(survey);
  return el('span', { class: `badge badge-${label.tone}` }, label.text);
}

function peopleCell(survey: SurveySummary): HTMLElement {
  const { total, submitted, partial } = survey.respondents;
  return el(
    'span',
    { class: 'people' },
    el('strong', { class: 'num' }, `${total} 人`),
    el('span', { class: 'muted num' }, `提出 ${submitted}・途中 ${partial}`),
  );
}

function titleCell(survey: SurveySummary): HTMLElement {
  return el(
    'div',
    {},
    el('a', { class: 'row-title', href: hrefOf({ kind: 'aggregate', id: survey.id }) }, survey.title),
    el('div', { class: 'row-meta' }, el('code', { class: 'code' }, survey.id)),
    el(
      'div',
      { class: 'row-meta' },
      survey.hasPassword
        ? el('span', {}, el('span', { 'aria-hidden': 'true' }, '🔒 '), 'パスワードあり')
        : el('span', {}, 'パスワードなし'),
    ),
  );
}

export async function mountSurveyList(host: HTMLElement, ctx: AdminContext): Promise<void> {
  const notices = el('div', { class: 'notices' });
  const body = el('div', {}, loadingNote());
  host.replaceChildren(
    el(
      'div',
      { class: 'page-head' },
      el('h2', { tabindex: '-1' }, 'アンケート'),
      el('a', { class: 'btn primary', href: hrefOf({ kind: 'publish' }) }, '公開する'),
    ),
    notices,
    body,
  );

  let surveys: readonly SurveySummary[] = [];
  let panel: { readonly id: string; readonly kind: PanelKind } | undefined;

  const closePanel = (focus: boolean): void => {
    const was = panel;
    panel = undefined;
    draw();
    if (focus && was !== undefined) focusTrigger(was.id, was.kind);
  };
  const focusTrigger = (id: string, kind: PanelKind): void => {
    for (const b of body.querySelectorAll('button[data-action]')) {
      if (b instanceof HTMLElement && b.dataset.id === id && b.dataset.action === kind) b.focus();
    }
  };
  const reload = async (): Promise<void> => {
    const result = await ctx.client.listSurveys();
    if (!result.ok) return body.replaceChildren(failureBanner(firstFailure(result.errors)));
    surveys = result.value;
    draw();
  };
  const finish = async (message: string): Promise<void> => {
    panel = undefined;
    notices.replaceChildren(el('p', { class: 'banner banner-ok', role: 'status' }, message));
    await reload();
  };

  const actionButton = (survey: SurveySummary, kind: PanelKind, label: string): HTMLElement => {
    const open = panel?.id === survey.id && panel.kind === kind;
    const button = el(
      'button',
      {
        type: 'button',
        class: `btn outline sm${kind === 'delete' ? ' danger-outline' : ''}`,
        'data-action': kind,
        'data-id': survey.id,
        'aria-expanded': open ? 'true' : 'false',
      },
      label,
    );
    return on(button, 'click', () => {
      panel = open ? undefined : { id: survey.id, kind };
      draw();
      if (open) focusTrigger(survey.id, kind);
      else body.querySelector<HTMLElement>('.panel input:not([hidden]):not([disabled]), .panel button')?.focus();
    });
  };

  const panelOf = (survey: SurveySummary, kind: PanelKind): HTMLElement => {
    const cancel = (): void => closePanel(true);
    switch (kind) {
      case 'status':
        return statusPanel(survey, ctx, (message) => void finish(message), cancel);
      case 'password':
        return passwordPanel(
          survey,
          ctx,
          (password, noPassword) => {
            notices.replaceChildren(
              renderSecretNotice(
                {
                  heading: `「${survey.title}」のパスワードを変えました`,
                  url: undefined,
                  password,
                  passwordNote: noPassword ? 'パスワードなしにしました（URL を知っていれば、入れます）。' : undefined,
                },
                ctx,
              ),
            );
            panel = undefined;
            void reload();
          },
          cancel,
        );
      case 'delete':
        return confirmPanel({
          heading: `「${survey.title}」を削除する`,
          warning: '削除すると、このアンケートの回答も、すべて消えます。元に戻せません。',
          expected: survey.id,
          actionLabel: '削除する',
          run: () => ctx.client.deleteSurvey(survey.id),
          done: () => void finish(`「${survey.title}」を削除しました。`),
          cancel,
        });
    }
  };

  const rowOf = (survey: SurveySummary): HTMLElement => {
    const cell = (label: string, ...children: (Node | string)[]): HTMLElement =>
      el('td', { 'data-label': label, class: label === 'アンケート' ? undefined : 'nowrap' }, ...children);
    return el(
      'tr',
      { class: 'row' },
      cell('アンケート', titleCell(survey)),
      cell('モード', shareLabel(survey.share)),
      cell('状態', statusBadge(survey)),
      cell('締め切り', survey.deadline === null ? '—' : formatDateTime(survey.deadline)),
      cell('回答者', peopleCell(survey)),
      el(
        'td',
        { class: 'actions-cell' },
        el(
          'div',
          { class: 'actions' },
          el('a', { class: 'btn outline sm', href: hrefOf({ kind: 'aggregate', id: survey.id }) }, '集計'),
          el('a', { class: 'btn outline sm', href: hrefOf({ kind: 'responses', id: survey.id }) }, '回答'),
          actionButton(survey, 'status', '公開の状態'),
          actionButton(survey, 'password', 'パスワード'),
          actionButton(survey, 'delete', '削除'),
        ),
      ),
    );
  };

  function draw(): void {
    if (surveys.length === 0) {
      body.replaceChildren(
        el(
          'p',
          { class: 'empty' },
          'まだ、アンケートがありません。「公開する」から、アンケートの JSON を選んでください。',
        ),
      );
      return;
    }
    const rows: HTMLElement[] = [];
    for (const survey of surveys) {
      rows.push(rowOf(survey));
      if (panel?.id === survey.id) {
        rows.push(
          el('tr', { class: 'panel-row' }, el('td', { colspan: String(COLUMNS) }, panelOf(survey, panel.kind))),
        );
      }
    }
    body.replaceChildren(
      el(
        'table',
        { class: 'table' },
        el('caption', { class: 'sr-only' }, 'アンケートの一覧'),
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            ...['アンケート', 'モード', '状態', '締め切り', '回答者', '操作'].map((h) => el('th', { scope: 'col' }, h)),
          ),
        ),
        el('tbody', {}, ...rows),
      ),
    );
  }

  await reload();
}

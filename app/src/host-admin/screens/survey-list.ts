// 一覧：アンケートを、カードで。主な操作は「集計」。そのほかは「…」のメニュー（回答一覧・設定・削除）にまとめる。
import type { SurveySummary } from '../api/survey';
import type { AdminContext } from '../context';
import { formatDateTime, untilLabel } from '../datetime';
import { el } from '../element';
import { icon } from '../icons';
import {
  isCollaborative,
  isInvite,
  roomCountLabel,
  roomStateLabel,
  shareLabel,
  sortSurveys,
  statusLabel,
} from '../labels';
import { openConfirm } from '../parts/confirm-modal';
import { copyUrlButton } from '../parts/copy-url-button';
import { emptyState } from '../parts/empty-state';
import { failurePanel, firstFailure } from '../parts/failure-banner';
import { redrawKeepingFocus } from '../parts/keep-focus';
import { skeleton } from '../parts/loading';
import { menuButton } from '../parts/menu';
import { statusChip } from '../parts/status-chip';
import { hrefOf } from '../route';

/** 提出・途中の割合の細い棒（幅は CSSOM で。読み上げは、aria-label の 1 文） */
function progress(survey: SurveySummary): HTMLElement {
  // 招待：招待した人に対する提出の割合（途中＝回答中）
  const { total, submitted, partial } =
    survey.invites !== undefined
      ? { total: survey.invites.total, submitted: survey.invites.submitted, partial: survey.invites.answering }
      : survey.respondents;
  if (total === 0) {
    return el(
      'p',
      { class: 'progress-text muted' },
      survey.invites !== undefined ? 'まだ、招待した人がいません' : 'まだ、回答がありません',
    );
  }
  if (isCollaborative(survey))
    return el(
      'p',
      { class: 'progress-text num' },
      el('strong', {}, roomCountLabel(survey.respondents)),
      el('span', { class: 'muted' }, `（${roomStateLabel(survey.respondents)}）`),
    );
  const done = el('span', { class: 'progress-done' });
  const part = el('span', { class: 'progress-part' });
  done.style.width = `${(submitted / total) * 100}%`;
  part.style.width = `${(partial / total) * 100}%`;
  return el(
    'div',
    { class: 'progress' },
    el(
      'div',
      {
        class: 'progress-track',
        role: 'img',
        'aria-label': `提出 ${submitted} 人・途中 ${partial} 人（回答者 ${total} 人）`,
      },
      done,
      part,
    ),
    el(
      'p',
      { class: 'progress-text num' },
      el('strong', {}, `${submitted} / ${total} 人`),
      ' が提出',
      partial > 0 && el('span', { class: 'muted' }, `（途中 ${partial} 人）`),
    ),
  );
}

function metaRow(survey: SurveySummary): HTMLElement {
  return el(
    'p',
    { class: 'meta' },
    statusChip(statusLabel(survey)),
    el('span', { class: 'meta-item' }, shareLabel(survey.share)),
    isInvite(survey)
      ? el('span', { class: 'chip chip-neutral' }, icon('mail', 14), '招待')
      : el('span', { class: 'meta-item' }, icon('lock', 14), survey.hasPassword ? 'パスワードあり' : 'パスワードなし'),
    survey.deadline !== null &&
      el(
        'span',
        { class: 'meta-item' },
        icon('expired', 14),
        `締め切り ${formatDateTime(survey.deadline)}（${untilLabel(survey.deadline)}）`,
      ),
    el('code', { class: 'code meta-id' }, survey.id),
  );
}

export async function mountSurveyList(host: HTMLElement, ctx: AdminContext): Promise<void> {
  const body = el('div', { class: 'stack' }, skeleton(3));
  host.replaceChildren(
    el(
      'div',
      { class: 'page-head' },
      el('h2', { class: 'page-title', tabindex: '-1' }, 'アンケート'),
      // 狭い画面では、ヘッダーのリンクを隠す。ここからも行ける
      el('a', { class: 'btn ghost sm', href: hrefOf({ kind: 'keys' }) }, icon('lock', 16), 'API キー（AI の接続）'),
    ),
    body,
  );

  let surveys: readonly SurveySummary[] = [];

  const reload = async (): Promise<void> => {
    const result = await ctx.client.listSurveys();
    if (!result.ok) {
      body.replaceChildren(failurePanel(firstFailure(result.errors), () => void reload()));
      return;
    }
    surveys = result.value;
    // 削除などのあと、押したカードが消えても、フォーカスは、一覧の頭（見出し）へ戻す
    redrawKeepingFocus(body, 'data-survey', draw, () => host.querySelector<HTMLElement>('h2'));
  };
  const finish = (message: string): void => {
    ctx.toast(message);
    void reload();
  };

  const cardOf = (survey: SurveySummary): HTMLElement => {
    const menu = menuButton(`「${survey.title}」のそのほかの操作`, [
      ...(isInvite(survey)
        ? [{ label: '招待者', icon: 'mail' as const, href: hrefOf({ kind: 'invites', id: survey.id }) }]
        : []),
      { label: '回答一覧', icon: 'people', href: hrefOf({ kind: 'responses', id: survey.id }) },
      {
        label: isInvite(survey) ? '設定（公開の状態）' : '設定（公開の状態・パスワード）',
        icon: 'closed',
        href: hrefOf({ kind: 'settings', id: survey.id }),
      },
      {
        label: '定義（JSON）をダウンロード',
        icon: 'download',
        href: ctx.client.definitionHref(survey.id),
        download: `${survey.id}.survey.json`,
      },
      {
        label: 'HTML（オフライン用）をダウンロード',
        icon: 'download',
        href: ctx.client.htmlHref(survey.id),
        download: `${survey.id}.html`,
      },
      {
        label: '削除…',
        icon: 'trash',
        danger: true,
        run: () =>
          openConfirm({
            heading: `「${survey.title}」を削除する`,
            warning: '削除すると、このアンケートの回答も、すべて消えます。元に戻せません。',
            expected: survey.id,
            actionLabel: '削除する',
            run: () => ctx.client.deleteSurvey(survey.id),
            done: () => finish(`「${survey.title}」を削除しました。`),
            host,
            opener: () => body.querySelector<HTMLElement>(`[data-survey="${survey.id}"] .menu button`),
          }),
      },
    ]);
    return el(
      'article',
      { class: 'card survey-card', 'data-survey': survey.id },
      el(
        'div',
        { class: 'survey-card-row' },
        el(
          'div',
          { class: 'survey-card-main' },
          el(
            'h3',
            { class: 'survey-card-title' },
            el('a', { href: hrefOf({ kind: 'aggregate', id: survey.id }) }, survey.title),
          ),
          metaRow(survey),
          progress(survey),
        ),
        el(
          'div',
          { class: 'survey-card-actions' },
          el('a', { class: 'btn outline sm', href: hrefOf({ kind: 'aggregate', id: survey.id }) }, '集計を見る'),
          !isInvite(survey) && copyUrlButton(survey.id, ctx, 'btn ghost sm', 'URL をコピー'),
          menu,
        ),
      ),
    );
  };

  function draw(): void {
    if (surveys.length === 0) {
      body.replaceChildren(
        emptyState(
          'まだ、アンケートがありません',
          'アンケートの JSON を選んで公開すると、回答者に渡す URL を作ります（配布・共同回答は、パスワードも作ります）。',
          el(
            'a',
            { class: 'btn primary', href: hrefOf({ kind: 'publish' }) },
            icon('plus', 18),
            'アンケートを公開する',
          ),
        ),
      );
      return;
    }
    body.replaceChildren(...sortSurveys(surveys).map(cardOf));
  }

  await reload();
}

// 設定：公開の状態・パスワード・回答用の URL・削除。
import type { SurveySummary } from '../api';
import type { AdminContext } from '../context';
import { el } from '../element';
import { icon } from '../icons';
import { isInvite, statusLabel } from '../labels';
import { confirmPanel } from '../parts/confirm-panel';
import { emptyState } from '../parts/empty-state';
import { failurePanel, firstFailure } from '../parts/failure-banner';
import { skeleton } from '../parts/loading';
import { passwordPanel } from '../parts/password-panel';
import { copyRow, renderSecretNotice } from '../parts/secret-notice';
import { settingCard } from '../parts/setting-card';
import { statusPanel } from '../parts/status-panel';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

const section = (title: string, lead: string, ...children: readonly Node[]): HTMLElement =>
  settingCard({ title, lead }, ...children);

function deleteSection(survey: SurveySummary, ctx: AdminContext): HTMLElement {
  const host = el('div', {});
  const open = el(
    'button',
    { type: 'button', class: 'btn outline danger-outline' },
    icon('trash', 16),
    'このアンケートを削除…',
  );
  const show = (): void => {
    host.replaceChildren(
      confirmPanel({
        heading: `「${survey.title}」を削除する`,
        warning: '削除すると、このアンケートの回答も、すべて消えます。元に戻せません。',
        expected: survey.id,
        actionLabel: '削除する',
        run: () => ctx.client.deleteSurvey(survey.id),
        done: () => ctx.navigate({ kind: 'list' }, `「${survey.title}」を削除しました。`),
        cancel: () => {
          host.replaceChildren(open);
          open.focus();
        },
      }),
    );
    host.querySelector<HTMLElement>('input')?.focus();
  };
  open.addEventListener('click', show);
  host.append(open);
  return section('削除', '回答も、すべて消えます。元に戻せません。', host);
}

function exportSection(id: string, ctx: AdminContext): HTMLElement {
  const row = (href: string, fileName: string, label: string, note: string): HTMLElement =>
    el(
      'li',
      { class: 'export-row' },
      el('a', { class: 'btn outline', href, download: fileName }, icon('download', 16), label),
      el('span', { class: 'muted' }, note),
    );
  return section(
    '書き出し',
    '公開しているアンケートを、ファイルとして保存します。',
    el(
      'ul',
      { class: 'export-list' },
      row(
        ctx.client.definitionHref(id),
        `${id}.survey.json`,
        '定義（JSON）をダウンロード',
        'intent を含む管理者用の全体です。',
      ),
      row(
        ctx.client.htmlHref(id),
        `${id}.html`,
        'HTML（オフライン用）をダウンロード',
        'そのまま渡せる単体の HTML です（intent は含みません）。',
      ),
    ),
  );
}

export async function mountSettings(host: HTMLElement, ctx: AdminContext, id: string): Promise<void> {
  host.replaceChildren(el('h2', { class: 'page-title', tabindex: '-1' }, '設定'), skeleton(2));
  const list = await ctx.client.listSurveys();
  if (!list.ok)
    return host.replaceChildren(failurePanel(firstFailure(list.errors), () => void mountSettings(host, ctx, id)));
  const survey = list.value.find((s) => s.id === id);
  const header = surveyHeader(id, survey, 'settings', ctx);
  if (survey === undefined) {
    return host.replaceChildren(
      header,
      emptyState(
        'このアンケートは、見つかりません',
        '削除されたかもしれません。',
        el('a', { class: 'btn outline', href: hrefOf({ kind: 'list' }) }, '一覧へ'),
      ),
    );
  }
  const secretHost = el('div', {});
  const label = statusLabel(survey);
  host.replaceChildren(
    header,
    secretHost,
    el(
      'div',
      { class: 'stack' },
      section(
        '公開の状態',
        `いまは「${label.text}」：${label.meaning}。`,
        statusPanel(survey, ctx, (message) => ctx.navigate({ kind: 'settings', id }, message)),
      ),
      isInvite(survey)
        ? section(
            'パスワード',
            '招待では、パスワードは使いません。',
            el(
              'a',
              { class: 'btn outline', href: hrefOf({ kind: 'invites', id }) },
              icon('mail', 16),
              '招待者を管理する',
            ),
          )
        : section(
            'パスワード',
            survey.hasPassword
              ? 'いまは、パスワードがあります。'
              : 'いまは、パスワードがありません（URL を知っていれば、誰でも入れます）。',
            passwordPanel(survey, ctx, (password, noPassword) => {
              secretHost.replaceChildren(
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
              secretHost.querySelector<HTMLElement>('input')?.focus();
            }),
          ),
      !isInvite(survey) &&
        section(
          '回答用の URL',
          'パスワードがあるときは、URL と別に伝えてください。',
          copyRow('回答者の URL', ctx.respondentUrl(id), 'URL をコピー', ctx),
        ),
      exportSection(id, ctx),
      deleteSection(survey, ctx),
    ),
  );
}

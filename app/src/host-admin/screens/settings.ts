// 設定：公開の状態・パスワード・回答用の URL・削除。
import type { SurveySummary } from '../api/survey';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import { isInvite, statusLabel } from '../labels';
import { openConfirm } from '../parts/confirm-modal';
import { copyRow } from '../parts/copy-row';
import { emptyState } from '../parts/empty-state';
import { failurePanel, firstFailure } from '../parts/failure-banner';
import { issuedPasswordSecret } from '../parts/issued-password';
import { skeleton } from '../parts/loading';
import { passwordPanel } from '../parts/password-panel';
import { openSecret } from '../parts/secret-modal';
import { settingCard } from '../parts/setting-card';
import { statusPanel } from '../parts/status-panel';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

const section = (title: string, lead: string, ...children: readonly Node[]): HTMLElement =>
  settingCard({ title, lead }, ...children);

function deleteSection(survey: SurveySummary, ctx: AdminContext, host: HTMLElement): HTMLElement {
  const open = el(
    'button',
    { type: 'button', class: 'btn outline danger-outline' },
    icon('trash', 16),
    'このアンケートを削除…',
  );
  on(open, 'click', () =>
    openConfirm({
      heading: `「${survey.title}」を削除する`,
      warning: '削除すると、このアンケートの回答も、すべて消えます。元に戻せません。',
      expected: survey.id,
      actionLabel: '削除する',
      run: () => ctx.client.deleteSurvey(survey.id),
      done: () => ctx.navigate({ kind: 'list' }, `「${survey.title}」を削除しました。`),
      host,
      opener: () => open,
    }),
  );
  return section('削除', '回答も、すべて消えます。元に戻せません。', open);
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
  const label = statusLabel(survey);
  const passwordLead = (s: SurveySummary): string =>
    s.hasPassword
      ? 'いまは、パスワードがあります。'
      : 'いまは、パスワードがありません（URL を知っていれば、誰でも入れます）。';
  const passwordCard = isInvite(survey)
    ? undefined
    : section(
        'パスワード',
        passwordLead(survey),
        passwordPanel(survey, ctx, (password, noPassword) => {
          void refreshPassword();
          if (password === undefined) {
            ctx.toast(
              noPassword ? 'パスワードなしにしました（URL を知っていれば、入れます）。' : 'パスワードを変えました。',
            );
            return;
          }
          openSecret(
            {
              host,
              opener: () => host.querySelector<HTMLElement>('form[aria-label$="のパスワード"] button[type="submit"]'),
            },
            issuedPasswordSecret({ heading: `「${survey.title}」のパスワードを変えました`, password }, ctx),
          );
        }),
      );
  /** パスワードを変えたあと：頭の「パスワードあり／なし」と、節の説明を、いまの状態にそろえる（モーダルは、そのまま） */
  async function refreshPassword(): Promise<void> {
    const fresh = await ctx.client.listSurveys();
    const now = fresh.ok ? fresh.value.find((s) => s.id === id) : undefined;
    if (now === undefined) return;
    host.querySelector('.survey-head')?.replaceWith(surveyHeader(id, now, 'settings', ctx));
    const lead = passwordCard?.querySelector('.setting-lead');
    if (lead) lead.textContent = passwordLead(now);
  }
  host.replaceChildren(
    header,
    el(
      'div',
      { class: 'stack' },
      section(
        '公開の状態',
        `いまは「${label.text}」：${label.meaning}。`,
        statusPanel(survey, ctx, (message) => ctx.navigate({ kind: 'settings', id }, message)),
      ),
      passwordCard ??
        section(
          'パスワード',
          '招待では、パスワードは使いません。',
          el(
            'a',
            { class: 'btn outline', href: hrefOf({ kind: 'invites', id }) },
            icon('mail', 16),
            '招待者を管理する',
          ),
        ),
      !isInvite(survey) &&
        section(
          '回答用の URL',
          'パスワードがあるときは、URL と別に伝えてください。',
          copyRow('回答者の URL', ctx.respondentUrl(id), 'URL をコピー', ctx),
        ),
      exportSection(id, ctx),
      deleteSection(survey, ctx, host),
    ),
  );
}

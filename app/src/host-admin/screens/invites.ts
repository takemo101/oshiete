// 招待：招待者の一覧・追加・URL の再発行・取り消し・期限と名前の変更・削除。
// URL は、追加と再発行の応答にだけ出る。画面は、それを 1 回だけ見せて（parts/issued-urls.ts）、閉じたら捨てる。
import type { Invitee } from '../api/invites';
import type { SurveySummary } from '../api/survey';
import type { AdminContext } from '../context';
import { agoLabel, formatDateTime, untilLabel } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { INVITE_STATUS_LABEL, isInvite } from '../labels';
import { emptyState } from '../parts/empty-state';
import { failurePanel, firstFailure } from '../parts/failure-banner';
import { inviteActions } from '../parts/invite-actions';
import { openAddInvites } from '../parts/invite-add';
import { redrawKeepingFocus } from '../parts/keep-focus';
import { skeleton } from '../parts/loading';
import { menuButton } from '../parts/menu';
import { statusChip } from '../parts/status-chip';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

function metaLine(invitee: Invitee, survey: SurveySummary): HTMLElement {
  const item = (label: string, value: string): HTMLElement =>
    el('span', { class: 'meta-item num' }, el('span', { class: 'meta-key' }, label), value);
  const expires =
    invitee.expiresAt !== null
      ? `${formatDateTime(invitee.expiresAt)}（${untilLabel(invitee.expiresAt)}）`
      : survey.deadline !== null
        ? `アンケートの期限に従う（${formatDateTime(survey.deadline)}）`
        : 'なし';
  return el(
    'p',
    { class: 'meta' },
    item(
      '最終アクセス',
      invitee.lastOpenedAt === null ? 'まだ' : `${agoLabel(invitee.lastOpenedAt)}（${invitee.openCount} 回）`,
    ),
    item('提出', invitee.submittedAt === null ? '—' : formatDateTime(invitee.submittedAt)),
    item('期限', expires),
  );
}

export async function mountInvites(host: HTMLElement, ctx: AdminContext, id: string): Promise<void> {
  host.replaceChildren(el('h2', { class: 'page-title', tabindex: '-1' }, '招待'), skeleton(2));
  const retry = (): void => void mountInvites(host, ctx, id);
  const [list, invitees] = await Promise.all([ctx.client.listSurveys(), ctx.client.invitees(id)]);
  if (!list.ok) return host.replaceChildren(failurePanel(firstFailure(list.errors), retry));
  const survey = list.value.find((s) => s.id === id);
  const header = surveyHeader(id, survey, 'invites', ctx);
  if (survey === undefined || !isInvite(survey)) {
    return host.replaceChildren(
      header,
      emptyState(
        survey === undefined ? 'このアンケートは、見つかりません' : 'このアンケートは、招待を使っていません',
        survey === undefined ? '削除されたかもしれません。' : 'パスワードで入るアンケートです。',
        el('a', { class: 'btn outline', href: hrefOf({ kind: 'list' }) }, '一覧へ'),
      ),
    );
  }
  if (!invitees.ok) return host.replaceChildren(header, failurePanel(firstFailure(invitees.errors), retry));

  const invited: SurveySummary = survey;
  let rows: readonly Invitee[] = invitees.value;

  const listHost = el('div', { class: 'stack' });

  const addButton = el('button', { type: 'button', class: 'btn primary' }, icon('plus', 18), '招待者を追加');
  on(addButton, 'click', () =>
    openAddInvites({
      ctx,
      host,
      surveyId: id,
      existingNames: () => rows.map((r) => r.name),
      opener: () => addButton,
      onAdded: () => void reload(),
    }),
  );

  // ---------- 一覧（読み込みと再描画は、この画面が持つ） ----------
  async function reload(): Promise<void> {
    // 統計のタイル（招待・未開封・回答中・提出済み）は、一覧と同じ時点のものに、そろえる
    const [result, summaries] = await Promise.all([ctx.client.invitees(id), ctx.client.listSurveys()]);
    const fresh = summaries.ok ? summaries.value.find((s) => s.id === id) : undefined;
    if (fresh !== undefined) host.querySelector('.survey-head')?.replaceWith(surveyHeader(id, fresh, 'invites', ctx));
    if (!result.ok) {
      listHost.replaceChildren(failurePanel(firstFailure(result.errors), () => void reload()));
      return;
    }
    rows = result.value;
    redrawKeepingFocus(listHost, 'data-invite', drawList, () => addButton);
  }
  const actions = inviteActions({
    ctx,
    host,
    surveyId: id,
    menuOf: (inviteId) => listHost.querySelector<HTMLElement>(`[data-invite="${inviteId}"] .menu button`),
    reissueButtonOf: (inviteId) =>
      listHost.querySelector<HTMLElement>(`[data-invite="${inviteId}"] button[aria-label$="再発行"]`),
    changed: (message) => {
      if (message !== undefined) ctx.toast(message);
      void reload();
    },
  });

  function rowOf(invitee: Invitee): HTMLElement {
    const reissueButton = el(
      'button',
      { type: 'button', class: 'btn outline sm', 'aria-label': `${invitee.name} の URL を再発行` },
      icon('refresh', 16),
      'URL を再発行',
    );
    on(reissueButton, 'click', () => actions.reissue(invitee, reissueButton));
    return el(
      'li',
      { class: 'card invite-row', 'data-invite': invitee.id },
      el(
        'div',
        { class: 'survey-card-row' },
        el(
          'div',
          { class: 'survey-card-main' },
          el(
            'p',
            { class: 'response-head' },
            el('strong', { class: 'invite-name' }, invitee.name),
            statusChip(INVITE_STATUS_LABEL[invitee.status]),
          ),
          metaLine(invitee, invited),
        ),
        el(
          'div',
          { class: 'survey-card-actions' },
          reissueButton,
          menuButton(`「${invitee.name}」のそのほかの操作`, [
            { label: '期限を変える', icon: 'expired', run: () => actions.setExpiry(invitee) },
            { label: '名前を直す', icon: 'edit', run: () => actions.rename(invitee) },
            ...(invitee.status === 'revoked'
              ? []
              : [{ label: '取り消し', icon: 'ban' as const, run: () => actions.revoke(invitee) }]),
            { label: '削除…', icon: 'trash', danger: true, run: () => actions.remove(invitee) },
          ]),
        ),
      ),
    );
  }

  function drawList(): void {
    listHost.replaceChildren(
      rows.length === 0
        ? emptyState('まだ、招待者がいません', '「招待者を追加」で名前を貼ると、専用の URL ができます。')
        : el('ul', { class: 'stack-list' }, ...rows.map(rowOf)),
    );
  }

  drawList();
  host.replaceChildren(header, el('div', { class: 'page-head' }, el('h3', {}, '招待者'), addButton), listHost);
}

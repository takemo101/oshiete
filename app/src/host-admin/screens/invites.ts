// 招待：招待者の一覧・追加・URL の再発行・取り消し・期限と名前の変更・削除。
// URL は、追加と再発行の応答にだけ出る。画面は、それを 1 回だけ見せて（parts/issued-urls.ts）、閉じたら捨てる。
import type { Invitee, SurveySummary } from '../api';
import type { Failure } from '../client';
import type { AdminContext } from '../context';
import { agoLabel, formatDateTime, untilLabel } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { INVITE_STATUS_LABEL, isInvite } from '../labels';
import { openConfirm } from '../parts/confirm-modal';
import { deadlineField } from '../parts/deadline-field';
import { emptyState } from '../parts/empty-state';
import { failureBanner, failurePanel, firstFailure } from '../parts/failure-banner';
import { openFormModal } from '../parts/form-modal';
import { checkNames, MAX_NAME_LENGTH, nameProblem } from '../parts/invite-names';
import { issuedUrlsSecret } from '../parts/issued-urls';
import { skeleton } from '../parts/loading';
import { menuButton } from '../parts/menu';
import { openSecret, showSecret } from '../parts/secret-modal';
import { statusChip } from '../parts/status-chip';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

/** 失敗の表示：サーバーの理由と、該当の名前（あれば、1 行ずつ） */
function failureWithNames(failure: Failure): HTMLElement {
  return failureBanner(
    failure,
    failure.names === undefined
      ? undefined
      : el('ul', { class: 'name-list' }, ...failure.names.map((n) => el('li', {}, n))),
  );
}

function statusMessages(check: ReturnType<typeof checkNames>): readonly string[] {
  const out: string[] = [];
  if (check.repeated.length > 0) out.push(`貼った中で、重なっています：${check.repeated.join('、')}`);
  if (check.existing.length > 0) out.push(`すでに招待済みです：${check.existing.join('、')}`);
  if (check.invalid.length > 0) {
    out.push(
      `使えない名前があります：${check.invalid.map((n) => `${n === '' ? '（空）' : n}（${nameProblem(n) ?? ''}）`).join('、')}`,
    );
  }
  if (check.limit !== undefined) out.push(check.limit);
  return out;
}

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

  // ---------- 追加（モーダルのフォーム → そのまま、URL の 1 回だけの表示に切り替わる） ----------
  const addButton = el('button', { type: 'button', class: 'btn primary' }, icon('plus', 18), '招待者を追加');
  function openAdd(): void {
    const names = el('textarea', {
      class: 'input names-input',
      rows: '6',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: '山田 太郎\n佐藤 花子',
    });
    const check = el('div', { class: 'names-check', role: 'status', 'aria-live': 'polite' });
    const expiry = deadlineField(null, false, {
      label: 'この招待の期限（任意）',
      hint: '空なら、アンケートの期限に従います。過ぎると、その人は読むだけになります',
    });
    const submit = el('button', { type: 'submit', class: 'btn primary', disabled: true }, '招待者を追加');
    const current = (): ReturnType<typeof checkNames> =>
      checkNames(
        names.value,
        rows.map((r) => r.name),
      );
    const refreshCheck = (): void => {
      const result = current();
      const problems = statusMessages(result);
      check.replaceChildren(
        ...(result.names.length === 0
          ? []
          : problems.length === 0
            ? [el('p', { class: 'num' }, `${result.names.length} 人を追加します`)]
            : problems.map((m) => el('p', { class: 'check-problem' }, m))),
      );
      submit.disabled = !result.ok;
      submit.textContent = result.names.length > 0 ? `招待者を追加（${result.names.length} 人）` : '招待者を追加';
    };
    on(names, 'input', refreshCheck);
    openFormModal({
      heading: '招待者を追加',
      size: 'md',
      host,
      opener: () => addButton,
      fields: [
        el(
          'p',
          { class: 'muted' },
          `名前を、1 行に 1 人で貼ってください（1 人 ${MAX_NAME_LENGTH} 文字まで）。追加すると、専用の URL を、1 回だけ表示します。`,
        ),
        el('label', { class: 'field-label-block' }, '招待する人の名前（1 行に 1 人）', names),
        check,
        expiry.node,
      ],
      submit,
      dirty: () => names.value.trim() !== '',
      run: () => {
        const limit = expiry.read();
        return ctx.client.addInvites(id, {
          names: current().names,
          ...(typeof limit === 'string' ? { expiresAt: limit } : {}),
        });
      },
      failure: failureWithNames,
      onSuccess: (added, modal) => {
        showSecret(
          modal,
          issuedUrlsSecret(
            { heading: `${added.length} 人の招待 URL を作りました`, items: added, filename: `${id}-invites.tsv` },
            ctx,
          ),
        );
        void reload();
      },
      firstField: () => names,
    });
  }
  on(addButton, 'click', openAdd);

  /** 行の「…」のボタン（描き直しのあとでも、取り直す） */
  const menuOf = (inviteId: string): HTMLElement | null =>
    listHost.querySelector<HTMLElement>(`[data-invite="${inviteId}"] .menu button`);

  // ---------- 一覧 ----------
  async function reload(): Promise<void> {
    const result = await ctx.client.invitees(id);
    if (!result.ok) {
      listHost.replaceChildren(failurePanel(firstFailure(result.errors), () => void reload()));
      return;
    }
    rows = result.value;
    drawList();
  }
  const done = (message: string): void => {
    ctx.toast(message);
    void reload();
  };

  const confirmRevoke = (invitee: Invitee): void =>
    openConfirm({
      heading: `「${invitee.name}」の URL を取り消す`,
      warning:
        'この URL は、すぐ使えなくなります。回答は、残ります。もう一度招待するときは、「URL を再発行」してください。',
      expected: undefined,
      actionLabel: '取り消す',
      run: () => ctx.client.revokeInvite(id, invitee.id),
      done: () => done(`「${invitee.name}」の URL を取り消しました。`),
      host,
      opener: () => menuOf(invitee.id),
    });

  const confirmDelete = (invitee: Invitee): void =>
    openConfirm({
      heading: `「${invitee.name}」を削除する`,
      warning: '招待者を、一覧から消します。この人の回答も、消えます。元に戻せません。',
      expected: undefined,
      actionLabel: '削除する',
      run: () => ctx.client.deleteInvite(id, invitee.id),
      done: () => done(`「${invitee.name}」を削除しました。`),
      host,
      opener: () => menuOf(invitee.id),
    });

  function openExpire(invitee: Invitee): void {
    const field = deadlineField(invitee.expiresAt, true, {
      label: `「${invitee.name}」の期限`,
      clearLabel: 'アンケートの期限に従う',
      hint: '過ぎると、その人は読むだけになります',
    });
    openFormModal({
      heading: '期限を変える',
      size: 'sm',
      host,
      opener: () => menuOf(invitee.id),
      fields: [field.node],
      submit: el('button', { type: 'submit', class: 'btn primary' }, '期限を変える'),
      dirty: () => false,
      validate: () =>
        field.read() === undefined ? '期限を入れるか、「アンケートの期限に従う」を選んでください。' : undefined,
      run: () => ctx.client.updateInvite(id, invitee.id, { expiresAt: field.read() ?? null }),
      onSuccess: (_, modal) => {
        modal.close();
        done(`「${invitee.name}」の期限を変えました。`);
      },
      firstField: () => field.node.querySelector<HTMLElement>('input'),
    });
  }

  function openRename(invitee: Invitee): void {
    const input = el('input', {
      type: 'text',
      class: 'input',
      autocomplete: 'off',
      maxlength: String(MAX_NAME_LENGTH * 2),
    });
    input.value = invitee.name;
    openFormModal({
      heading: '名前を直す',
      size: 'sm',
      host,
      opener: () => menuOf(invitee.id),
      fields: [el('label', { class: 'field-label-block' }, '新しい名前', input)],
      submit: el('button', { type: 'submit', class: 'btn primary' }, '名前を直す'),
      dirty: () => input.value.trim() !== invitee.name,
      validate: () => {
        const name = input.value.trim();
        if (name === invitee.name) return '名前が、変わっていません。';
        return nameProblem(name);
      },
      run: () => ctx.client.updateInvite(id, invitee.id, { name: input.value.trim() }),
      failure: failureWithNames,
      onSuccess: (_, modal) => {
        modal.close();
        done(`名前を「${input.value.trim()}」に直しました。`);
      },
      firstField: () => input,
    });
  }

  function reissue(invitee: Invitee, button: HTMLElement): void {
    button.setAttribute('aria-busy', 'true');
    void ctx.client.reissueInvite(id, invitee.id).then((result) => {
      button.removeAttribute('aria-busy');
      if (!result.ok) {
        ctx.toast(firstFailure(result.errors).messages.join(' '));
        return;
      }
      openSecret(
        {
          host,
          // 一覧は、再読み込みで描き直される：その人の「URL を再発行」に戻す
          opener: () =>
            listHost.querySelector<HTMLElement>(`[data-invite="${invitee.id}"] button[aria-label$="再発行"]`),
        },
        issuedUrlsSecret(
          {
            heading: `「${result.value.name}」の URL を作り直しました。古い URL は、もう使えません`,
            items: [result.value],
            filename: `${id}-invites.tsv`,
          },
          ctx,
        ),
      );
      void reload();
    });
  }

  function rowOf(invitee: Invitee): HTMLElement {
    const reissueButton = el(
      'button',
      { type: 'button', class: 'btn outline sm', 'aria-label': `${invitee.name} の URL を再発行` },
      icon('refresh', 16),
      'URL を再発行',
    );
    on(reissueButton, 'click', () => reissue(invitee, reissueButton));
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
            { label: '期限を変える', icon: 'expired', run: () => openExpire(invitee) },
            { label: '名前を直す', icon: 'edit', run: () => openRename(invitee) },
            { label: '取り消し', icon: 'ban', run: () => confirmRevoke(invitee) },
            { label: '削除…', icon: 'trash', danger: true, run: () => confirmDelete(invitee) },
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

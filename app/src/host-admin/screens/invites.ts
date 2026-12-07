// 招待：招待者の一覧・追加・URL の再発行・取り消し・期限と名前の変更・削除。
// URL は、追加と再発行の応答にだけ出る。画面は、それを 1 回だけ見せて（parts/issued-urls.ts）、閉じたら捨てる。
import type { Invitee, IssuedInvite, SurveySummary } from '../api';
import type { Failure } from '../client';
import type { AdminContext } from '../context';
import { agoLabel, formatDateTime, untilLabel } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { INVITE_STATUS_LABEL, isInvite } from '../labels';
import { confirmPanel } from '../parts/confirm-panel';
import { deadlineField } from '../parts/deadline-field';
import { emptyState } from '../parts/empty-state';
import { failureBanner, failurePanel, firstFailure } from '../parts/failure-banner';
import { checkNames, MAX_NAME_LENGTH, nameProblem } from '../parts/invite-names';
import { issuedUrls } from '../parts/issued-urls';
import { skeleton } from '../parts/loading';
import { menuButton } from '../parts/menu';
import { statusChip } from '../parts/status-chip';
import { surveyHeader } from '../parts/survey-header';
import { hrefOf } from '../route';

type PanelKind = 'revoke' | 'delete' | 'expire' | 'rename';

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
  let panel: { readonly id: string; readonly kind: PanelKind } | undefined;
  /** 追加・再発行の直後だけ持つ URL（閉じたら、捨てる） */
  let issued: readonly IssuedInvite[] | undefined;
  let issuedHeading = '';

  const issuedHost = el('div', {});
  const listHost = el('div', { class: 'stack' });

  // ---------- 追加 ----------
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
  const addMessage = el('div', { class: 'panel-message' });
  const addButton = el('button', { type: 'submit', class: 'btn primary', disabled: true }, '招待者を追加');
  const refreshCheck = (): void => {
    const result = checkNames(
      names.value,
      rows.map((r) => r.name),
    );
    const problems = statusMessages(result);
    check.replaceChildren(
      ...(result.names.length === 0
        ? []
        : problems.length === 0
          ? [el('p', { class: 'num' }, `${result.names.length} 人を追加します`)]
          : problems.map((m) => el('p', { class: 'check-problem' }, m))),
    );
    addButton.disabled = !result.ok;
    addButton.textContent = result.names.length > 0 ? `招待者を追加（${result.names.length} 人）` : '招待者を追加';
  };
  on(names, 'input', refreshCheck);
  const addForm = el(
    'form',
    { class: 'card setting', 'aria-label': '招待者を追加', novalidate: true },
    el(
      'div',
      { class: 'setting-head' },
      el('h3', { class: 'setting-title' }, '招待者を追加'),
      el(
        'p',
        { class: 'setting-lead' },
        `名前を、1 行に 1 人で貼ってください（1 人 ${MAX_NAME_LENGTH} 文字まで）。追加すると、専用の URL を、1 回だけ表示します。`,
      ),
    ),
    el(
      'div',
      { class: 'setting-body' },
      el('label', { class: 'field-label-block' }, '招待する人の名前（1 行に 1 人）', names),
      check,
      expiry.node,
      addMessage,
      el('div', { class: 'actions' }, addButton),
    ),
  );
  on(addForm, 'submit', (event) => {
    event.preventDefault();
    const result = checkNames(
      names.value,
      rows.map((r) => r.name),
    );
    if (!result.ok) return;
    const limit = expiry.read();
    addButton.disabled = true;
    addButton.setAttribute('aria-busy', 'true');
    addMessage.replaceChildren();
    void ctx.client
      .addInvites(id, { names: result.names, ...(typeof limit === 'string' ? { expiresAt: limit } : {}) })
      .then((added) => {
        addButton.removeAttribute('aria-busy');
        if (!added.ok) {
          addMessage.replaceChildren(failureWithNames(firstFailure(added.errors)));
          refreshCheck();
          return;
        }
        names.value = '';
        showIssued(`${added.value.length} 人の招待 URL を作りました`, added.value);
        refreshCheck();
        void reload();
      });
  });

  // ---------- URL の一覧（1 回だけ） ----------
  function showIssued(heading: string, items: readonly IssuedInvite[]): void {
    issued = items;
    issuedHeading = heading;
    drawIssued();
  }
  function drawIssued(): void {
    if (issued === undefined) {
      issuedHost.replaceChildren();
      return;
    }
    issuedHost.replaceChildren(
      issuedUrls(
        {
          heading: issuedHeading,
          items: issued,
          filename: `${id}-invites.tsv`,
          onClose: () => {
            issued = undefined;
            issuedHeading = '';
          },
        },
        ctx,
      ),
    );
  }

  // ---------- 一覧 ----------
  async function reload(): Promise<void> {
    const result = await ctx.client.invitees(id);
    if (!result.ok) {
      listHost.replaceChildren(failurePanel(firstFailure(result.errors), () => void reload()));
      return;
    }
    rows = result.value;
    drawList();
    refreshCheck();
  }
  const done = (message: string): void => {
    panel = undefined;
    ctx.toast(message);
    void reload();
  };
  const closePanel = (): void => {
    panel = undefined;
    drawList();
  };

  function panelOf(invitee: Invitee, kind: PanelKind): HTMLElement {
    switch (kind) {
      case 'revoke':
        return confirmPanel({
          heading: `「${invitee.name}」の URL を取り消す`,
          warning:
            'この URL は、すぐ使えなくなります。回答は、残ります。もう一度招待するときは、「URL を再発行」してください。',
          expected: undefined,
          actionLabel: '取り消す',
          run: () => ctx.client.revokeInvite(id, invitee.id),
          done: () => done(`「${invitee.name}」の URL を取り消しました。`),
          cancel: closePanel,
        });
      case 'delete':
        return confirmPanel({
          heading: `「${invitee.name}」を削除する`,
          warning: '招待者を、一覧から消します。この人の回答も、消えます。元に戻せません。',
          expected: undefined,
          actionLabel: '削除する',
          run: () => ctx.client.deleteInvite(id, invitee.id),
          done: () => done(`「${invitee.name}」を削除しました。`),
          cancel: closePanel,
        });
      case 'expire':
        return expirePanel(invitee);
      case 'rename':
        return renamePanel(invitee);
    }
  }

  function expirePanel(invitee: Invitee): HTMLElement {
    const field = deadlineField(invitee.expiresAt, true, {
      label: `「${invitee.name}」の期限`,
      clearLabel: 'アンケートの期限に従う',
      hint: '過ぎると、その人は読むだけになります',
    });
    const message = el('div', { class: 'panel-message' });
    const submit = el('button', { type: 'submit', class: 'btn primary' }, '期限を変える');
    const form = el(
      'form',
      { class: 'panel', 'aria-label': `${invitee.name} の期限` },
      field.node,
      message,
      el(
        'div',
        { class: 'actions' },
        submit,
        on(el('button', { type: 'button', class: 'btn outline' }, 'やめる'), 'click', closePanel),
      ),
    );
    on(form, 'keydown', (event) => {
      if (event.key === 'Escape') closePanel();
    });
    on(form, 'submit', (event) => {
      event.preventDefault();
      const value = field.read();
      if (value === undefined) {
        message.replaceChildren(
          failureBanner({
            kind: 'shape',
            status: undefined,
            messages: ['期限を入れるか、「アンケートの期限に従う」を選んでください。'],
          }),
        );
        return;
      }
      submit.disabled = true;
      void ctx.client.updateInvite(id, invitee.id, { expiresAt: value }).then((result) => {
        submit.disabled = false;
        if (result.ok) return done(`「${invitee.name}」の期限を変えました。`);
        message.replaceChildren(failureBanner(firstFailure(result.errors)));
      });
    });
    return form;
  }

  function renamePanel(invitee: Invitee): HTMLElement {
    const input = el('input', {
      type: 'text',
      class: 'input',
      autocomplete: 'off',
      maxlength: String(MAX_NAME_LENGTH * 2),
    });
    input.value = invitee.name;
    const message = el('div', { class: 'panel-message' });
    const submit = el('button', { type: 'submit', class: 'btn primary' }, '名前を直す');
    const form = el(
      'form',
      { class: 'panel', 'aria-label': `${invitee.name} の名前` },
      el('label', { class: 'field-label-block' }, '新しい名前', input),
      message,
      el(
        'div',
        { class: 'actions' },
        submit,
        on(el('button', { type: 'button', class: 'btn outline' }, 'やめる'), 'click', closePanel),
      ),
    );
    on(form, 'keydown', (event) => {
      if (event.key === 'Escape') closePanel();
    });
    on(form, 'submit', (event) => {
      event.preventDefault();
      const name = input.value.trim();
      const problem = nameProblem(name);
      if (problem !== undefined) {
        message.replaceChildren(failureBanner({ kind: 'shape', status: undefined, messages: [problem] }));
        return;
      }
      if (name === invitee.name) return closePanel();
      submit.disabled = true;
      void ctx.client.updateInvite(id, invitee.id, { name }).then((result) => {
        submit.disabled = false;
        if (result.ok) return done(`名前を「${name}」に直しました。`);
        message.replaceChildren(failureWithNames(firstFailure(result.errors)));
      });
    });
    return form;
  }

  function reissue(invitee: Invitee, button: HTMLElement): void {
    button.setAttribute('aria-busy', 'true');
    void ctx.client.reissueInvite(id, invitee.id).then((result) => {
      button.removeAttribute('aria-busy');
      if (!result.ok) {
        ctx.toast(firstFailure(result.errors).messages.join(' '));
        return;
      }
      showIssued(`「${result.value.name}」の URL を作り直しました。古い URL は、もう使えません`, [result.value]);
      void reload();
    });
  }

  function rowOf(invitee: Invitee): HTMLElement {
    const open =
      (kind: PanelKind): (() => void) =>
      () => {
        panel = { id: invitee.id, kind };
        drawList();
        listHost.querySelector<HTMLElement>('.panel input, .panel button')?.focus();
      };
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
            { label: '期限を変える', icon: 'expired', run: open('expire') },
            { label: '名前を直す', icon: 'edit', run: open('rename') },
            { label: '取り消し', icon: 'ban', run: open('revoke') },
            { label: '削除…', icon: 'trash', danger: true, run: open('delete') },
          ]),
        ),
      ),
      panel?.id === invitee.id && panelOf(invitee, panel.kind),
    );
  }

  function drawList(): void {
    listHost.replaceChildren(
      rows.length === 0
        ? emptyState(
            'まだ、招待者がいません',
            '上の欄に名前を貼って、追加してください。追加すると、専用の URL ができます。',
          )
        : el('ul', { class: 'stack-list' }, ...rows.map(rowOf)),
    );
  }

  drawList();
  refreshCheck();
  host.replaceChildren(header, issuedHost, addForm, listHost);
}

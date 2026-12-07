// 招待者の行の操作：URL の再発行・取り消し・削除・期限を変える・名前を直す。
// 状態（一覧・読み込み）は、画面が持つ。ここは、操作と、そのモーダルだけ。終わったら `changed` を呼ぶ（画面が、一覧を読み直す）。
import type { Invitee } from '../api/invites';
import type { AdminContext } from '../context';
import { el } from '../element';
import { openConfirm } from './confirm-modal';
import { deadlineField } from './deadline-field';
import { failureWithNames, firstFailure } from './failure-banner';
import { openFormModal } from './form-modal';
import { issuedUrlsSecret } from './issued-urls';
import { MAX_NAME_LENGTH, nameProblem } from './name-rule';
import { openSecret } from './secret-modal';

export interface InviteActionsDeps {
  readonly ctx: AdminContext;
  readonly host: HTMLElement;
  readonly surveyId: string;
  /** 行の「…」のボタン（描き直しのあとでも、取り直す） */
  readonly menuOf: (inviteId: string) => HTMLElement | null | undefined;
  /** 行の「URL を再発行」のボタン */
  readonly reissueButtonOf: (inviteId: string) => HTMLElement | null | undefined;
  /** 変わった（一覧を読み直す）。`message` は、短い知らせ */
  readonly changed: (message?: string) => void;
}

export interface InviteActions {
  revoke(invitee: Invitee): void;
  remove(invitee: Invitee): void;
  setExpiry(invitee: Invitee): void;
  rename(invitee: Invitee): void;
  /** 再発行：`button` は、実行中の印（aria-busy）を付ける先 */
  reissue(invitee: Invitee, button: HTMLElement): void;
}

export function inviteActions(deps: InviteActionsDeps): InviteActions {
  const { ctx, host, surveyId, menuOf, changed } = deps;

  return {
    revoke: (invitee) =>
      openConfirm({
        heading: `「${invitee.name}」の URL を取り消す`,
        warning:
          'この URL は、すぐ使えなくなります。回答は、残ります。もう一度招待するときは、「URL を再発行」してください。',
        expected: undefined,
        actionLabel: '取り消す',
        run: () => ctx.client.revokeInvite(surveyId, invitee.id),
        done: () => changed(`「${invitee.name}」の URL を取り消しました。`),
        host,
        opener: () => menuOf(invitee.id),
      }),

    remove: (invitee) =>
      openConfirm({
        heading: `「${invitee.name}」を削除する`,
        warning: '招待者を、一覧から消します。この人の回答も、消えます。元に戻せません。',
        expected: undefined,
        actionLabel: '削除する',
        run: () => ctx.client.deleteInvite(surveyId, invitee.id),
        done: () => changed(`「${invitee.name}」を削除しました。`),
        host,
        opener: () => menuOf(invitee.id),
      }),

    setExpiry: (invitee) => {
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
        run: () => ctx.client.updateInvite(surveyId, invitee.id, { expiresAt: field.read() ?? null }),
        onSuccess: (_, modal) => {
          modal.close();
          changed(`「${invitee.name}」の期限を変えました。`);
        },
        firstField: () => field.node.querySelector<HTMLElement>('input'),
      });
    },

    rename: (invitee) => {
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
        run: () => ctx.client.updateInvite(surveyId, invitee.id, { name: input.value.trim() }),
        failure: failureWithNames,
        onSuccess: (_, modal) => {
          modal.close();
          changed(`名前を「${input.value.trim()}」に直しました。`);
        },
        firstField: () => input,
      });
    },

    reissue: (invitee, button) => {
      button.setAttribute('aria-busy', 'true');
      void ctx.client.reissueInvite(surveyId, invitee.id).then((result) => {
        button.removeAttribute('aria-busy');
        if (!result.ok) {
          ctx.toast(firstFailure(result.errors).messages.join(' '));
          return;
        }
        openSecret(
          {
            host,
            // 一覧は、再読み込みで描き直される：その人の「URL を再発行」に戻す
            opener: () => deps.reissueButtonOf(invitee.id),
          },
          issuedUrlsSecret(
            {
              heading: `「${result.value.name}」の URL を作り直しました。古い URL は、もう使えません`,
              items: [result.value],
              filename: `${surveyId}-invites.tsv`,
            },
            ctx,
          ),
        );
        changed();
      });
    },
  };
}

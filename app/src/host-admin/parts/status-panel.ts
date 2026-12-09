import type { SurveySummary } from '../api/survey';
import type { ApiResult } from '../client';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { isInvite, statusLabel } from '../labels';
import { deadlineField } from './deadline-field';
import { failureBanner, firstFailure } from './failure-banner';
import { segmented } from './segmented';

type Mode = 'open' | 'closed' | 'hidden';

const TITLE: Readonly<Record<Mode, string>> = { open: '公開中', closed: '公開停止（参照のみ）', hidden: '閲覧禁止' };

/** 公開の状態の切り替え：公開中＝期限を変えられる・参照のみ＝回答者への一言を添えられる */
export function statusPanel(
  survey: SurveySummary,
  ctx: AdminContext,
  done: (message: string) => void,
  cancel?: () => void,
): HTMLFormElement {
  // 招待に、パスワードの文言は持ち込まない（専用の URL で入る）
  const who = isInvite(survey) ? '招待された人は、専用の URL から' : '回答者は';
  const mode = segmented<Mode>({
    name: `status-${survey.id}`,
    legend: '公開の状態',
    value: survey.status,
    options: [
      { value: 'open', title: TITLE.open, note: `${who}、答えて、提出できます。`, icon: 'open' },
      {
        value: 'closed',
        title: TITLE.closed,
        note: `${who}、自分の回答を読むだけです。一言を添えられます。`,
        icon: 'closed',
      },
      {
        value: 'hidden',
        title: TITLE.hidden,
        note: '回答者は、入れません（存在しないものとして扱います）。回答は、消えずに残ります。',
        icon: 'hidden',
      },
    ],
  });
  const deadline = deadlineField(survey.deadline, true);
  const note = el('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    autocomplete: 'off',
    value: survey.closeMessage,
  });
  const noteField = el('label', { class: 'field-label-block' }, '回答者に出す一言（任意）', note);
  const message = el('div', { class: 'panel-message' });
  const submit = el('button', { type: 'submit', class: 'btn primary' }, '変更する');

  const sync = (): void => {
    noteField.hidden = mode.value() !== 'closed';
    deadline.node.hidden = mode.value() !== 'open';
  };
  mode.onChange(sync);

  const form = el(
    'form',
    { class: 'stack-sm', 'aria-label': `「${survey.title}」の公開の状態` },
    mode.node,
    noteField,
    deadline.node,
    message,
    el(
      'div',
      { class: 'actions' },
      submit,
      cancel !== undefined && on(el('button', { type: 'button', class: 'btn outline' }, 'やめる'), 'click', cancel),
    ),
  );
  sync();
  if (cancel !== undefined) {
    on(form, 'keydown', (event) => {
      if (event.key === 'Escape') cancel();
    });
  }

  const request = (status: Mode): Promise<ApiResult<true>> => {
    switch (status) {
      case 'open':
        return ctx.client.open(survey.id, deadline.read());
      case 'closed':
        return ctx.client.close(survey.id, note.value.trim() === '' ? undefined : note.value.trim());
      case 'hidden':
        return ctx.client.hide(survey.id);
    }
  };

  on(form, 'submit', (event) => {
    event.preventDefault();
    const status = mode.value();
    message.replaceChildren();
    // 期限が過ぎたままでは、「公開中」にしても、回答者は読むだけ：新しい期限か「期限なし」を求める
    const limit = deadline.read();
    if (
      status === 'open' &&
      (typeof limit === 'string' ? Date.parse(limit) <= Date.now() : limit === undefined && survey.expired)
    ) {
      message.replaceChildren(
        failureBanner({
          kind: 'shape',
          status: undefined,
          messages: [
            '締め切りが過ぎています。公開中にするには、これからの時刻を入れるか、「期限なし」にしてください。',
          ],
        }),
      );
      return;
    }
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    void request(status).then((result) => {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      if (result.ok) {
        const after = statusLabel({ status, effectiveStatus: status, expired: false });
        return done(`「${survey.title}」の公開の状態を、「${TITLE[status]}」にしました。${after.meaning}。`);
      }
      message.replaceChildren(failureBanner(firstFailure(result.errors)));
    });
  });
  return form;
}

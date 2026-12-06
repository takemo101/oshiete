import type { Status, SurveySummary } from '../api';
import type { ApiResult } from '../client';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { deadlineField } from './deadline-field';
import { failureBanner, firstFailure } from './failure-banner';

const CHOICES: readonly { readonly value: Status; readonly title: string; readonly note: string }[] = [
  { value: 'open', title: '公開中', note: '回答者が、答えて、提出できます' },
  { value: 'closed', title: '公開停止（参照のみ）', note: '回答者は、パスワードで入って、自分の回答を読むだけです' },
  { value: 'hidden', title: '閲覧禁止', note: '回答者は、入れません。回答は、消えずに残ります' },
];

/** 公開の状態の切り替え。公開中＝期限を変えられる・参照のみ＝回答者への一言を添えられる */
export function statusPanel(
  survey: SurveySummary,
  ctx: AdminContext,
  done: (message: string) => void,
  cancel: () => void,
): HTMLFormElement {
  const name = `status-${survey.id}`;
  const radios = CHOICES.map((c) => {
    const input = el('input', { type: 'radio', name, value: c.value });
    input.checked = c.value === survey.status;
    return { choice: c, input };
  });
  const selected = (): Status => radios.find((r) => r.input.checked)?.choice.value ?? survey.status;

  const deadline = deadlineField(survey.deadline, true);
  const note = el('input', { type: 'text', class: 'input', maxlength: '200', autocomplete: 'off' });
  const noteField = el('label', { class: 'field-label-block' }, '回答者に出す一言（任意）', note);
  const message = el('div', { class: 'panel-message' });
  const submit = el('button', { type: 'submit', class: 'btn primary sm' }, '変更する');

  const sync = (): void => {
    noteField.hidden = selected() !== 'closed';
    deadline.node.hidden = selected() !== 'open';
  };

  const form = el(
    'form',
    { class: 'panel', 'aria-label': `「${survey.title}」の公開の状態` },
    el('h3', {}, '公開の状態を変える'),
    el(
      'fieldset',
      { class: 'fieldset' },
      el('legend', {}, '公開の状態'),
      ...radios.map(({ choice, input }) =>
        el(
          'label',
          { class: 'choice' },
          on(input, 'change', sync),
          el('span', {}, el('strong', {}, choice.title), el('small', {}, choice.note)),
        ),
      ),
    ),
    noteField,
    deadline.node,
    message,
    el(
      'div',
      { class: 'actions' },
      submit,
      on(el('button', { type: 'button', class: 'btn outline sm' }, 'やめる'), 'click', cancel),
    ),
  );
  sync();
  on(form, 'keydown', (event) => {
    if (event.key === 'Escape') cancel();
  });

  const request = (status: Status): Promise<ApiResult<true>> => {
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
    const status = selected();
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void request(status).then((result) => {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      if (result.ok)
        return done(
          `「${survey.title}」の公開の状態を、「${CHOICES.find((c) => c.value === status)?.title ?? status}」にしました。`,
        );
      message.replaceChildren(failureBanner(firstFailure(result.errors)));
    });
  });
  return form;
}

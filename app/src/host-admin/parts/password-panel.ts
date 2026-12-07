import type { SurveySummary } from '../api/survey';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { failureBanner, firstFailure } from './failure-banner';
import { passwordField } from './password-field';

/** 回答者のパスワードの変更。自動で作ったときの新しいパスワードは、`done` で、1 回だけ渡す */
export function passwordPanel(
  survey: SurveySummary,
  ctx: AdminContext,
  done: (password: string | undefined, noPassword: boolean) => void,
  cancel?: () => void,
): HTMLFormElement {
  const field = passwordField(`password-${survey.id}`);
  const message = el('div', { class: 'panel-message' });
  const submit = el('button', { type: 'submit', class: 'btn primary' }, '変更する');
  const form = el(
    'form',
    { class: 'stack-sm', 'aria-label': `「${survey.title}」のパスワード` },
    el(
      'p',
      { class: 'hint' },
      '変えると、これまでのパスワードで入っていた人も、入り直しになります。回答は、残ります。',
    ),
    field.node,
    message,
    el(
      'div',
      { class: 'actions' },
      submit,
      cancel !== undefined && on(el('button', { type: 'button', class: 'btn outline' }, 'やめる'), 'click', cancel),
    ),
  );
  if (cancel !== undefined) {
    on(form, 'keydown', (event) => {
      if (event.key === 'Escape') cancel();
    });
  }
  on(form, 'submit', (event) => {
    event.preventDefault();
    const read = field.read();
    if (!read.ok) {
      message.replaceChildren(failureBanner({ kind: 'shape', status: undefined, messages: [read.message] }));
      return;
    }
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void ctx.client.changePassword(survey.id, read.choice).then((result) => {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      if (result.ok) {
        field.reset();
        return done(result.value.password, read.choice.noPassword === true);
      }
      message.replaceChildren(failureBanner(firstFailure(result.errors)));
    });
  });
  return form;
}

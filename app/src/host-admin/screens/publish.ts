// 公開：定義の JSON のファイルを選び、モード・パスワード・締め切りを決めて送る。
// 作ったパスワードは、成功の応答の画面に 1 回だけ出す。409 は、サーバーの理由を出して、「上書きする（force）」を選べる。

import type { Share } from '../api';
import { isRecord } from '../api';
import type { PublishRequest } from '../client';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { deadlineField } from '../parts/deadline-field';
import { failureBanner, firstFailure } from '../parts/failure-banner';
import { passwordField } from '../parts/password-field';
import { renderSecretNotice } from '../parts/secret-notice';
import { hrefOf } from '../route';

interface LoadedSurvey {
  readonly id: string;
  readonly title: string;
  readonly json: unknown;
}

type Loaded = { readonly ok: true; readonly survey: LoadedSurvey } | { readonly ok: false; readonly message: string };

/** 定義の JSON を読んで、URL に使う `id` を取り出す（中身の検査は、サーバーがする） */
export function parseSurveyFile(text: string): Loaded {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { ok: false, message: `JSON として読めません（${e instanceof Error ? e.message : String(e)}）。` };
  }
  if (!isRecord(json)) return { ok: false, message: 'アンケートの JSON（{ … }）ではありません。' };
  if (typeof json.id !== 'string' || json.id === '')
    return { ok: false, message: '定義に、文字の「id」がありません。' };
  return { ok: true, survey: { id: json.id, title: typeof json.title === 'string' ? json.title : json.id, json } };
}

const readFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(typeof reader.result === 'string' ? reader.result : ''));
    reader.addEventListener('error', () => reject(reader.error ?? new Error('ファイルを読めませんでした')));
    reader.readAsText(file);
  });

const SHARES: readonly { readonly value: Share; readonly title: string; readonly note: string }[] = [
  { value: 'distribute', title: '配布', note: '回答者が、おのおの、匿名で答えます。ここで、集計と回答一覧を見ます' },
  {
    value: 'collaborate',
    title: '共同回答',
    note: '全員で 1 つの回答を編集します（まだ使えません。公開はできます）。公開したあとは、変えられません',
  },
];

export function mountPublish(host: HTMLElement, ctx: AdminContext): void {
  const fileInput = el('input', { type: 'file', accept: '.json,application/json', class: 'input' });
  const fileNote = el('div', { class: 'panel-message', role: 'status' });
  const shareRadios = SHARES.map((s) => {
    const input = el('input', { type: 'radio', name: 'share', value: s.value });
    input.checked = s.value === 'distribute';
    return { share: s, input };
  });
  const password = passwordField('publish-password');
  const deadline = deadlineField(null, false);
  const message = el('div', { class: 'panel-message' });
  const submit = el('button', { type: 'submit', class: 'btn primary', disabled: true }, '公開する');

  let loaded: LoadedSurvey | undefined;

  const form = el(
    'form',
    { class: 'card form', novalidate: true },
    el(
      'div',
      { class: 'field' },
      el('label', { class: 'field-label-block' }, 'アンケートの JSON（survey.json）', fileInput),
      el(
        'p',
        { class: 'hint' },
        '画像を使うときは、「oshiete host publish」 で公開してください（画像を埋め込みます）。この画面は、画像を埋め込み済みの JSON を、そのまま送ります。',
      ),
      fileNote,
    ),
    el(
      'fieldset',
      { class: 'fieldset' },
      el('legend', {}, 'モード'),
      ...shareRadios.map(({ share, input }) =>
        el(
          'label',
          { class: 'choice' },
          input,
          el('span', {}, el('strong', {}, share.title), el('small', {}, share.note)),
        ),
      ),
    ),
    password.node,
    deadline.node,
    message,
    el('div', { class: 'actions' }, submit),
  );

  host.replaceChildren(el('div', { class: 'page-head' }, el('h2', { tabindex: '-1' }, 'アンケートを公開する')), form);

  const shareValue = (): Share => shareRadios.find((r) => r.input.checked)?.share.value ?? 'distribute';

  on(fileInput, 'change', () => {
    loaded = undefined;
    submit.disabled = true;
    message.replaceChildren();
    const file = fileInput.files?.[0];
    if (file === undefined) return fileNote.replaceChildren();
    fileNote.replaceChildren(el('span', { class: 'muted' }, '読み込んでいます…'));
    readFile(file).then(
      (text) => {
        const result = parseSurveyFile(text);
        if (!result.ok)
          return fileNote.replaceChildren(el('p', { class: 'banner banner-danger', role: 'alert' }, result.message));
        loaded = result.survey;
        submit.disabled = false;
        fileNote.replaceChildren(
          el(
            'p',
            {},
            '読み込みました：',
            el('strong', {}, result.survey.title),
            ' ',
            el('code', { class: 'code' }, result.survey.id),
          ),
        );
      },
      (e: unknown) =>
        fileNote.replaceChildren(
          el(
            'p',
            { class: 'banner banner-danger', role: 'alert' },
            `ファイルを読めませんでした（${e instanceof Error ? e.message : String(e)}）。`,
          ),
        ),
    );
  });

  const showResult = (
    survey: LoadedSurvey,
    created: boolean,
    url: string,
    generated: string | undefined,
    noPassword: boolean,
  ): void => {
    host.replaceChildren(
      el('div', { class: 'page-head' }, el('h2', { tabindex: '-1' }, created ? '公開しました' : '更新しました')),
      renderSecretNotice(
        {
          heading: `「${survey.title}」${created ? 'を公開しました' : 'を更新しました'}`,
          url,
          password: generated,
          passwordNote: noPassword ? 'パスワードなしです（URL を知っていれば、入れます）。' : undefined,
        },
        ctx,
      ),
      el(
        'div',
        { class: 'actions' },
        el('a', { class: 'btn primary', href: hrefOf({ kind: 'list' }) }, '一覧へ'),
        el('a', { class: 'btn outline', href: hrefOf({ kind: 'publish' }) }, '別のアンケートを公開する'),
      ),
    );
    host.querySelector<HTMLElement>('h2')?.focus();
  };

  const send = (force: boolean): void => {
    if (loaded === undefined) return;
    const target = loaded;
    const pass = password.read();
    if (!pass.ok) {
      message.replaceChildren(el('p', { class: 'banner banner-danger', role: 'alert' }, pass.message));
      return;
    }
    const limit = deadline.read();
    const request: PublishRequest = {
      survey: target.json,
      share: shareValue(),
      ...pass.choice,
      ...(typeof limit === 'string' ? { deadline: limit } : {}),
    };
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void ctx.client.publish(target.id, request, force).then((result) => {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      if (result.ok)
        return showResult(
          target,
          result.value.created,
          result.value.url,
          result.value.password,
          pass.choice.noPassword === true,
        );
      const failure = firstFailure(result.errors);
      const forceButton =
        failure.status === 409
          ? on(el('button', { type: 'button', class: 'btn danger sm' }, '上書きする（force）'), 'click', () =>
              send(true),
            )
          : undefined;
      message.replaceChildren(
        failureBanner(
          failure,
          forceButton === undefined
            ? undefined
            : el(
                'p',
                { class: 'hint' },
                '回答のあるアンケートの定義を変えると、これまでの回答と合わなくなることがあります。それでも、上書きするときだけ押してください。',
              ),
          forceButton,
        ),
      );
    });
  };

  on(form, 'submit', (event) => {
    event.preventDefault();
    send(false);
  });
}

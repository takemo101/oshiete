// 公開：ファイル → モード → パスワード → 締め切り の順に決めて、送る。
// 作ったパスワードは、成功の応答の画面に 1 回だけ出す。409 は、サーバーの理由を出して、「上書きする（force）」を選べる。

import { isRecord } from '../api/parse';
import type { Share } from '../api/survey';
import type { PublishRequest } from '../client';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';
import { copyRow } from '../parts/copy-row';
import { deadlineField } from '../parts/deadline-field';
import { failureBanner, firstFailure } from '../parts/failure-banner';
import { issuedPasswordSecret } from '../parts/issued-password';
import { passwordField } from '../parts/password-field';
import { openSecret } from '../parts/secret-modal';
import { segmented } from '../parts/segmented';
import { settingCard } from '../parts/setting-card';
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

const alertText = (message: string): HTMLElement =>
  failureBanner({ kind: 'shape', status: undefined, messages: [message] });

/** 公開のモード。招待は、share＝distribute・access＝invite で送る */
type PublishMode = Share | 'invite';

export function mountPublish(host: HTMLElement, ctx: AdminContext): void {
  const fileInput = el('input', { type: 'file', accept: '.json,application/json', class: 'sr-only' });
  const dropTitle = el('span', { class: 'drop-title' }, 'アンケートの JSON を選ぶ');
  const dropHint = el('span', { class: 'drop-hint' }, 'survey.json');
  const dropzone = el(
    'label',
    { class: 'dropzone' },
    fileInput,
    icon('file', 28),
    el('span', { class: 'drop-text' }, dropTitle, dropHint),
  );
  const fileNote = el('div', { class: 'panel-message', role: 'status' });
  const share = segmented<PublishMode>({
    name: 'share',
    legend: 'モード',
    value: 'distribute',
    options: [
      {
        value: 'distribute',
        title: '配布',
        note: '回答者が、おのおの、匿名で答えます。ここで、集計と回答一覧を見ます。',
        icon: 'people',
      },
      {
        value: 'collaborate',
        title: '共同回答',
        note: '全員で 1 つの回答を編集します（まだ使えません。公開はできます）。公開したあとは、変えられません。',
        icon: 'people',
      },
      {
        value: 'invite',
        title: '招待',
        note: '名前を入れた招待者ごとに、専用の URL を作ります。本人だけが、記名で答えます（パスワードは使いません）。公開したあとは、変えられません。',
        icon: 'mail',
      },
    ],
  });
  const password = passwordField('publish-password');
  const deadline = deadlineField(null, false);
  const message = el('div', { class: 'panel-message' });
  const submit = el('button', { type: 'submit', class: 'btn primary lg', disabled: true }, '公開する');
  const ready = el('p', { class: 'hint' }, '先に、アンケートの JSON を選んでください。');

  const passwordCard = settingCard({ no: 3, title: 'パスワードを決める' }, password.node);
  const inviteNote = settingCard(
    { no: 3, title: 'パスワード' },
    el('p', {}, '招待では、パスワードは使いません。公開したあと、招待者を追加します。'),
  );
  inviteNote.hidden = true;
  share.onChange((mode) => {
    passwordCard.hidden = mode === 'invite';
    inviteNote.hidden = mode !== 'invite';
  });

  let loaded: LoadedSurvey | undefined;

  const form = el(
    'form',
    { class: 'publish', novalidate: true },
    settingCard(
      {
        no: 1,
        title: 'アンケートを選ぶ',
        lead: '画像つきの定義は、CLI の oshiete host publish で公開してください。',
      },
      dropzone,
      fileNote,
    ),
    settingCard({ no: 2, title: 'モードを決める' }, share.node),
    passwordCard,
    inviteNote,
    settingCard({ no: 4, title: '締め切りを決める' }, deadline.node),
    message,
    el('div', { class: 'publish-bar' }, ready, submit),
  );

  host.replaceChildren(
    el('div', { class: 'page-head' }, el('h2', { class: 'page-title', tabindex: '-1' }, 'アンケートを公開する')),
    form,
  );

  on(fileInput, 'change', () => {
    loaded = undefined;
    submit.disabled = true;
    message.replaceChildren();
    ready.hidden = false;
    const file = fileInput.files?.[0];
    if (file === undefined) return fileNote.replaceChildren();
    fileNote.replaceChildren(el('span', { class: 'muted' }, '読み込んでいます…'));
    readFile(file).then(
      (text) => {
        const result = parseSurveyFile(text);
        if (!result.ok) return fileNote.replaceChildren(alertText(result.message));
        loaded = result.survey;
        submit.disabled = false;
        ready.hidden = true;
        dropTitle.textContent = file.name;
        dropHint.textContent = '別のファイルに替えるときは、もう一度選んでください';
        fileNote.replaceChildren(
          el(
            'p',
            { class: 'loaded' },
            icon('check', 16),
            '読み込みました：',
            el('strong', {}, result.survey.title),
            ' ',
            el('code', { class: 'code' }, result.survey.id),
          ),
        );
      },
      (e: unknown) =>
        fileNote.replaceChildren(
          alertText(`ファイルを読めませんでした（${e instanceof Error ? e.message : String(e)}）。`),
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
      el(
        'div',
        { class: 'page-head' },
        el('h2', { class: 'page-title', tabindex: '-1' }, created ? '公開しました' : '更新しました'),
      ),
      el(
        'section',
        {
          class: 'card notice-card',
          'aria-label': `「${survey.title}」${created ? 'を公開しました' : 'を更新しました'}`,
        },
        el(
          'h3',
          { class: 'with-icon' },
          icon('check', 20),
          `「${survey.title}」${created ? 'を公開しました' : 'を更新しました'}`,
        ),
        copyRow('回答者の URL', url, 'URL をコピー', ctx),
        generated !== undefined
          ? el('p', { class: 'muted' }, 'パスワードは、別の画面（ダイアログ）に、1 回だけ表示しています。')
          : noPassword
            ? el('p', { class: 'muted' }, 'パスワードなしです（URL を知っていれば、入れます）。')
            : undefined,
      ),
      el(
        'div',
        { class: 'actions' },
        el('a', { class: 'btn primary', href: hrefOf({ kind: 'aggregate', id: survey.id }) }, '集計を見る'),
        el('a', { class: 'btn outline', href: hrefOf({ kind: 'list' }) }, '一覧へ'),
        el('a', { class: 'btn ghost', href: hrefOf({ kind: 'publish' }) }, '別のアンケートを公開する'),
      ),
    );
    host.querySelector<HTMLElement>('h2')?.focus();
    if (generated !== undefined) {
      openSecret(
        { host, opener: () => host.querySelector<HTMLElement>('a.btn.primary') },
        issuedPasswordSecret({ heading: `「${survey.title}」のパスワードを作りました`, password: generated }, ctx),
      );
    }
  };

  const send = (force: boolean): void => {
    if (loaded === undefined) return;
    const target = loaded;
    const mode = share.value();
    const invite = mode === 'invite';
    // 招待では、パスワードを使わない（入力は、読まない）
    const pass = invite ? ({ ok: true, choice: {} } as const) : password.read();
    if (!pass.ok) {
      message.replaceChildren(alertText(pass.message));
      return;
    }
    const limit = deadline.read();
    const request: PublishRequest = {
      survey: target.json,
      share: mode === 'invite' ? 'distribute' : mode,
      ...(invite ? { access: 'invite' as const } : {}),
      ...pass.choice,
      ...(typeof limit === 'string' ? { deadline: limit } : {}),
    };
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    message.replaceChildren();
    void ctx.client.publish(target.id, request, force).then((result) => {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      if (result.ok && invite) {
        // 招待：URL は、まだ無い。招待者を追加する画面へ
        return ctx.navigate(
          { kind: 'invites', id: target.id },
          `「${target.title}」を公開しました。招待者を追加してください。`,
        );
      }
      if (result.ok) {
        return showResult(
          target,
          result.value.created,
          result.value.url,
          result.value.password,
          pass.choice.noPassword === true,
        );
      }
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

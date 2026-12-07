// 追加・再発行の直後に、1 回だけ出す URL の一覧。
// URL は、この関数の変数（`urls`）にだけ持ち、閉じたら捨てる。DOM には、見せている間だけ、入力欄の値として置く（属性・data-*・ハッシュ・保存先には、置かない）。
import type { IssuedInvite } from '../api';
import type { AdminContext } from '../context';
import { el, on } from '../element';
import { icon } from '../icons';

/** 名前と URL を、タブ区切り・1 行に 1 人（名前に、タブ・改行は入らない） */
export const tabSeparated = (items: readonly { readonly name: string; readonly url: string }[]): string =>
  `${items.map((i) => `${i.name}\t${i.url}`).join('\n')}\n`;

export interface IssuedSpec {
  readonly heading: string;
  readonly items: readonly IssuedInvite[];
  /** 保存するファイルの名前 */
  readonly filename: string;
  /** 閉じたあと（呼び出し側が、持っていた参照を捨てる） */
  readonly onClose: () => void;
}

export function issuedUrls(spec: IssuedSpec, ctx: AdminContext): HTMLElement {
  let urls: readonly { readonly name: string; readonly url: string }[] = spec.items.map((i) => ({
    name: i.name,
    url: i.url,
  }));
  const status = el('p', { class: 'copy-status', role: 'status' });
  const say = (text: string): void => {
    status.textContent = text;
  };

  const rows = urls.map((item) => {
    const input = el('input', {
      type: 'text',
      readonly: true,
      class: 'input copy-input',
      'aria-label': `${item.name} の URL`,
      autocomplete: 'off',
    });
    input.value = item.url;
    const copy = on(
      el(
        'button',
        { type: 'button', class: 'btn outline sm', 'aria-label': `${item.name} の URL をコピー` },
        icon('copy', 16),
        'コピー',
      ),
      'click',
      () => {
        input.select();
        void ctx.copyText(item.url).then((copied) => {
          say(
            copied
              ? `${item.name} の URL をコピーしました`
              : 'コピーできませんでした。欄を選んで、手でコピーしてください',
          );
        });
      },
    );
    return el(
      'li',
      { class: 'issued-row' },
      el('span', { class: 'issued-name' }, item.name),
      el('div', { class: 'copy-line' }, input, copy),
    );
  });

  const confirmHost = el('div', {});
  const root = el('section', { class: 'card notice-card', 'aria-label': spec.heading });

  const close = (): void => {
    urls = [];
    root.remove();
    spec.onClose();
  };
  const askClose = (): void => {
    const keep = on(el('button', { type: 'button', class: 'btn outline' }, '戻る'), 'click', () =>
      confirmHost.replaceChildren(),
    );
    confirmHost.replaceChildren(
      el(
        'div',
        { class: 'panel panel-danger', role: 'group', 'aria-label': '閉じる前の確認' },
        el('p', {}, '閉じると、これらの URL は、二度と表示されません。コピーか保存は、お済みですか？'),
        el(
          'div',
          { class: 'actions' },
          on(el('button', { type: 'button', class: 'btn danger' }, '閉じる（二度と表示されません）'), 'click', close),
          keep,
        ),
      ),
    );
    keep.focus();
  };

  root.append(
    el('h3', { class: 'with-icon' }, icon('check', 20), spec.heading),
    el(
      'p',
      { class: 'banner banner-warn', role: 'note' },
      icon('alert', 18),
      el(
        'span',
        { class: 'banner-body' },
        el('strong', {}, 'この URL は、いま 1 回しか表示されません。閉じると、二度と表示されません。'),
        el(
          'span',
          {},
          'コピーするか、ファイルとして保存して、招待した人に渡してください。URL を知っている人は、その人として回答できます。保存したファイルも、他の人に見えない安全な場所で扱ってください。',
        ),
      ),
    ),
    el('ul', { class: 'issued-list' }, ...rows),
    el(
      'div',
      { class: 'actions' },
      ...(urls.length > 1
        ? [
            on(
              el('button', { type: 'button', class: 'btn outline' }, icon('copy', 16), 'すべてコピー（名前と URL）'),
              'click',
              () => {
                void ctx.copyText(tabSeparated(urls)).then((copied) => {
                  say(
                    copied
                      ? `${urls.length} 人分の名前と URL をコピーしました`
                      : 'コピーできませんでした。1 つずつコピーするか、ファイルに保存してください',
                  );
                });
              },
            ),
          ]
        : []),
      on(
        el('button', { type: 'button', class: 'btn outline' }, icon('download', 16), 'ファイルとして保存'),
        'click',
        () => {
          ctx.saveText(spec.filename, tabSeparated(urls));
          say('保存しました。安全な場所で扱ってください');
        },
      ),
      on(el('button', { type: 'button', class: 'btn primary' }, '閉じる'), 'click', askClose),
    ),
    status,
    confirmHost,
  );
  return root;
}

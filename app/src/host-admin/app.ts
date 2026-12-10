// 管理画面の本体：枠（細いヘッダ・短い知らせ）と、ハッシュのルーティング。
import { browserTheme } from '../appearance/browser';
import { createAdminClient } from './client';
import type { AdminContext } from './context';
import { el } from './element';
import { icon } from './icons';
import { themeButton } from './parts/theme-button';
import { createToaster } from './parts/toast';
import { whoParts } from './parts/who';
import { hrefOf, parseRoute, type Route } from './route';
import { mountAggregate } from './screens/aggregate';
import { mountInvites } from './screens/invites';
import { mountKeys } from './screens/keys';
import { mountPublish } from './screens/publish';
import { mountResponses } from './screens/responses';
import { mountSettings } from './screens/settings';
import { mountSurveyList } from './screens/survey-list';

export interface AdminEnvironment {
  readonly fetch: typeof fetch;
  readonly copyText: (text: string) => Promise<boolean>;
  readonly saveText: (filename: string, text: string) => void;
  readonly window: Window;
}

export interface AdminApp {
  /** いまの画面が、描き終わったときに解決する（テスト用） */
  readonly ready: () => Promise<void>;
  readonly stop: () => void;
}

export function mountAdmin(root: HTMLElement, env: AdminEnvironment): AdminApp {
  const main = el('main', { id: 'main', class: 'main' });
  const toaster = createToaster();
  const appearance = themeButton(browserTheme(), (message) => toaster.show(message));
  /** ログイン中の名前（`whoami` が返ってから出す。返らなければ、空のまま） */
  const who = el('span', { class: 'who' });
  const listLink = el('a', { class: 'nav-link', href: hrefOf({ kind: 'list' }) }, 'アンケート');
  const keysLink = el('a', { class: 'nav-link', href: hrefOf({ kind: 'keys' }) }, 'API キー');
  root.replaceChildren(
    el(
      'header',
      { class: 'hd' },
      el(
        'div',
        { class: 'hd-row' },
        el(
          'a',
          { class: 'brand', href: hrefOf({ kind: 'list' }) },
          'oshiete',
          el('span', { class: 'brand-sub' }, '管理'),
        ),
        el(
          'nav',
          { class: 'nav', 'aria-label': '主なメニュー' },
          who,
          listLink,
          keysLink,
          el('a', { class: 'btn primary sm', href: hrefOf({ kind: 'publish' }) }, icon('plus', 16), '公開する'),
          appearance.node,
        ),
      ),
    ),
    el('div', { class: 'wrap' }, main),
    toaster.node,
  );

  let pendingNotice: string | undefined;
  let pending: Promise<void> = Promise.resolve();
  let generation = 0;

  const ctx: AdminContext = {
    client: createAdminClient(env.fetch),
    copyText: env.copyText,
    saveText: env.saveText,
    mcpUrl: `${env.window.location.origin}/mcp`,
    toast: toaster.show,
    respondentUrl: (id) => `${env.window.location.origin}/s/${encodeURIComponent(id)}`,
    replaceRoute: (route) => env.window.history.replaceState(null, '', hrefOf(route)),
    navigate: (route, message) => {
      pendingNotice = message;
      const hash = hrefOf(route);
      if (env.window.location.hash === hash) render();
      else env.window.location.hash = hash;
    },
  };

  // 名前は、飾り。取れなくても（旧い Worker・設定の途中）、画面の本体は、そのまま使える
  const identity = ctx.client.whoami().then((r) => {
    if (r.ok) who.replaceChildren(...whoParts(r.value));
  });

  const mountRoute = (route: Route, page: HTMLElement): Promise<void> | void => {
    switch (route.kind) {
      case 'list':
        return mountSurveyList(page, ctx);
      case 'publish':
        return mountPublish(page, ctx);
      case 'keys':
        return mountKeys(page, ctx);
      case 'aggregate':
        return mountAggregate(page, ctx, route.id);
      case 'responses':
        return mountResponses(page, ctx, route.id, undefined);
      case 'invites':
        return mountInvites(page, ctx, route.id);
      case 'settings':
        return mountSettings(page, ctx, route.id);
      case 'response':
        return mountResponses(page, ctx, route.id, route.rid);
      case 'notFound':
        page.replaceChildren(
          el('h2', { class: 'page-title', tabindex: '-1' }, '見つかりません'),
          el('p', {}, el('a', { href: hrefOf({ kind: 'list' }) }, 'アンケートの一覧へ')),
        );
    }
  };

  function render(): void {
    const mine = ++generation;
    const page = el('div', { class: 'page' });
    const route = parseRoute(env.window.location.hash);
    if (pendingNotice !== undefined) toaster.show(pendingNotice);
    pendingNotice = undefined;
    if (route.kind === 'list') listLink.setAttribute('aria-current', 'page');
    else listLink.removeAttribute('aria-current');
    if (route.kind === 'keys') keysLink.setAttribute('aria-current', 'page');
    else keysLink.removeAttribute('aria-current');
    main.replaceChildren(page);
    pending = Promise.resolve(mountRoute(route, page)).then(() => {
      // モーダルが開いていれば（URL から開いた回答の詳細）、そちらが、フォーカスを持つ
      if (mine === generation && page.querySelector('dialog[open]') === null)
        page.querySelector<HTMLElement>('h2')?.focus();
    });
  }

  const onHashChange = (): void => render();
  env.window.addEventListener('hashchange', onHashChange);
  render();

  return {
    ready: async () => {
      await identity;
      let current: Promise<void>;
      do {
        current = pending;
        await current;
      } while (current !== pending);
    },
    stop: () => {
      env.window.removeEventListener('hashchange', onHashChange);
      appearance.stop();
    },
  };
}

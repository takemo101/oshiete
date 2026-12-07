// ヘッダーの、ログイン中の名前。Cloudflare Access のときは「Access」の印も出す（名前は、文字として表示する）。
import type { Whoami } from '../api/whoami';
import { el } from '../element';

export function whoParts(who: Whoami): readonly Node[] {
  return [
    el('span', { class: 'who-name', title: '管理者としてログイン中' }, who.user),
    who.auth === 'access' ? el('span', { class: 'who-badge' }, 'Access') : undefined,
  ].filter((node): node is HTMLElement => node !== undefined);
}

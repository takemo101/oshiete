// ハッシュのルーティング（`#/`・`#/publish`・`#/s/<id>/aggregate`・`#/s/<id>/responses`・`#/s/<id>/responses/<rid>`）。
export type Route =
  | { readonly kind: 'list' }
  | { readonly kind: 'publish' }
  | { readonly kind: 'keys' }
  | { readonly kind: 'aggregate'; readonly id: string }
  | { readonly kind: 'responses'; readonly id: string }
  | { readonly kind: 'settings'; readonly id: string }
  | { readonly kind: 'invites'; readonly id: string }
  | { readonly kind: 'response'; readonly id: string; readonly rid: string }
  | { readonly kind: 'notFound' };

function decode(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined; // 壊れた %-エンコード：存在しない画面として扱う
  }
}

export function parseRoute(hash: string): Route {
  const parts = hash
    .replace(/^#\/?/, '')
    .split('/')
    .filter((p) => p !== '')
    .map(decode);
  if (parts.some((p) => p === undefined)) return { kind: 'notFound' };
  const [head, id, tab, rid, ...rest] = parts;
  if (rest.length > 0) return { kind: 'notFound' };
  if (head === undefined && id === undefined) return { kind: 'list' };
  if (head === 'publish' && id === undefined) return { kind: 'publish' };
  if (head === 'keys' && id === undefined) return { kind: 'keys' };
  if (head === 's' && id !== undefined) {
    if (tab === undefined || tab === 'aggregate')
      return rid === undefined ? { kind: 'aggregate', id } : { kind: 'notFound' };
    if (tab === 'invites') return rid === undefined ? { kind: 'invites', id } : { kind: 'notFound' };
    if (tab === 'settings') return rid === undefined ? { kind: 'settings', id } : { kind: 'notFound' };
    if (tab === 'responses') return rid === undefined ? { kind: 'responses', id } : { kind: 'response', id, rid };
  }
  return { kind: 'notFound' };
}

export function hrefOf(route: Route): string {
  switch (route.kind) {
    case 'list':
      return '#/';
    case 'publish':
      return '#/publish';
    case 'keys':
      return '#/keys';
    case 'aggregate':
      return `#/s/${encodeURIComponent(route.id)}/aggregate`;
    case 'responses':
      return `#/s/${encodeURIComponent(route.id)}/responses`;
    case 'invites':
      return `#/s/${encodeURIComponent(route.id)}/invites`;
    case 'settings':
      return `#/s/${encodeURIComponent(route.id)}/settings`;
    case 'response':
      return `#/s/${encodeURIComponent(route.id)}/responses/${encodeURIComponent(route.rid)}`;
    case 'notFound':
      return '#/';
  }
}

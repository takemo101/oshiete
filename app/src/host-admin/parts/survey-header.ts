// 1 つのアンケートの画面（集計・回答一覧）の頭：題・状態・人数・タブ・CSV。
import type { SurveySummary } from '../api';
import type { AdminContext } from '../context';
import { formatDateTime } from '../datetime';
import { el } from '../element';
import { shareLabel, statusLabel } from '../labels';
import { hrefOf } from '../route';

export type Tab = 'aggregate' | 'responses';

export function surveyHeader(
  id: string,
  survey: SurveySummary | undefined,
  active: Tab,
  ctx: AdminContext,
): HTMLElement {
  const tab = (kind: Tab, label: string): HTMLElement =>
    el('a', { class: 'tab', href: hrefOf({ kind, id }), 'aria-current': active === kind ? 'page' : undefined }, label);
  const label = survey === undefined ? undefined : statusLabel(survey);
  return el(
    'header',
    { class: 'survey-head' },
    el('p', { class: 'crumb' }, el('a', { href: hrefOf({ kind: 'list' }) }, '← アンケートの一覧')),
    el('h2', { tabindex: '-1' }, survey?.title ?? id),
    el(
      'p',
      { class: 'row-meta' },
      el('code', { class: 'code' }, id),
      survey !== undefined && ` ・ ${shareLabel(survey.share)} ・ `,
      label !== undefined && el('span', { class: `badge badge-${label.tone}` }, label.text),
      survey !== undefined && survey.deadline !== null && ` ・ 締め切り ${formatDateTime(survey.deadline)}`,
    ),
    el(
      'div',
      { class: 'tabs-row' },
      el(
        'nav',
        { class: 'tabs', 'aria-label': 'このアンケートの画面' },
        tab('aggregate', '集計'),
        tab('responses', '回答一覧'),
      ),
      el('a', { class: 'btn outline sm', href: ctx.client.csvHref(id), download: `${id}.csv` }, 'CSV をダウンロード'),
    ),
  );
}

// 1 つのアンケートの画面（集計・回答一覧・設定）の頭：パンくず・題・状態・大きな数字・タブ・CSV。
import type { RespondentCounts, SurveySummary } from '../api';
import type { AdminContext } from '../context';
import { formatDateTime, untilLabel } from '../datetime';
import { el } from '../element';
import { icon } from '../icons';
import { isCollaborative, roomStateLabel, shareLabel, statusLabel, submittedRatio } from '../labels';
import { hrefOf } from '../route';
import { copyUrlButton } from './copy-url-button';
import { statTiles, type Tile } from './stat-tiles';
import { statusChip } from './status-chip';

export type Tab = 'aggregate' | 'responses' | 'settings';

const TABS: readonly { readonly kind: Tab; readonly label: string }[] = [
  { kind: 'aggregate', label: '集計' },
  { kind: 'responses', label: '回答一覧' },
  { kind: 'settings', label: '設定' },
];

const percent = (ratio: number): string => `${Math.round(ratio * 100)}`;

function metaRow(survey: SurveySummary): HTMLElement {
  const label = statusLabel(survey);
  const deadline =
    survey.deadline === null
      ? undefined
      : el(
          'span',
          { class: 'meta-item' },
          icon('expired', 14),
          `締め切り ${formatDateTime(survey.deadline)}（${untilLabel(survey.deadline)}）`,
        );
  return el(
    'p',
    { class: 'meta' },
    statusChip(label),
    el('span', { class: 'meta-item' }, shareLabel(survey.share)),
    el('span', { class: 'meta-item' }, icon('lock', 14), survey.hasPassword ? 'パスワードあり' : 'パスワードなし'),
    deadline,
  );
}

const tiles = (counts: RespondentCounts): readonly Tile[] => [
  { label: '回答者', value: String(counts.total), unit: '人' },
  { label: '提出', value: String(counts.submitted), unit: '人' },
  { label: '途中', value: String(counts.partial), unit: '人' },
  {
    label: '提出率',
    value: percent(submittedRatio(counts)),
    unit: '%',
    note: `${counts.submitted} / ${counts.total} 人`,
  },
];

/** 共同回答：回答は 1 件だけ。人数・提出率は、意味がない */
const roomTiles = (counts: RespondentCounts): readonly Tile[] => [
  { label: '共同回答', value: String(counts.total), unit: '件' },
  { label: '状態', value: roomStateLabel(counts) },
];

export function surveyHeader(
  id: string,
  survey: SurveySummary | undefined,
  active: Tab,
  ctx: AdminContext,
): HTMLElement {
  const title = survey?.title ?? id;
  const tab = (kind: Tab, label: string): HTMLElement =>
    el('a', { class: 'tab', href: hrefOf({ kind, id }), 'aria-current': active === kind ? 'page' : undefined }, label);
  const counts = survey?.respondents;
  return el(
    'header',
    { class: 'survey-head' },
    el(
      'nav',
      { class: 'crumbs', 'aria-label': 'いまの場所' },
      el('a', { href: hrefOf({ kind: 'list' }) }, 'アンケート'),
      icon('chevron', 14),
      el('span', { 'aria-current': 'page' }, title),
    ),
    el('div', { class: 'head-row' }, el('h2', { class: 'page-title', tabindex: '-1' }, title), copyUrlButton(id, ctx)),
    survey === undefined ? el('p', { class: 'meta' }, el('code', { class: 'code' }, id)) : metaRow(survey),
    counts !== undefined &&
      statTiles(survey !== undefined && isCollaborative(survey) ? roomTiles(counts) : tiles(counts)),
    el(
      'div',
      { class: 'tabs-row' },
      el('nav', { class: 'tabs', 'aria-label': 'このアンケートの画面' }, ...TABS.map((t) => tab(t.kind, t.label))),
      el(
        'a',
        { class: 'btn ghost sm', href: ctx.client.csvHref(id), download: `${id}.csv` },
        icon('download', 16),
        'CSV をダウンロード',
      ),
    ),
  );
}

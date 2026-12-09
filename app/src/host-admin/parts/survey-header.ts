// 1 つのアンケートの画面（集計・回答一覧・設定）の頭：パンくず・題・状態・大きな数字・タブ・CSV。
import type { InviteCounts, RespondentCounts, SurveySummary } from '../api/survey';
import type { AdminContext } from '../context';
import { formatDateTime, untilLabel } from '../datetime';
import { el } from '../element';
import { icon } from '../icons';
import { isCollaborative, isInvite, roomStateLabel, shareLabel, statusLabel, submittedRatio } from '../labels';
import { hrefOf } from '../route';
import { copyUrlButton } from './copy-url-button';
import { statTiles, type Tile } from './stat-tiles';
import { statusChip } from './status-chip';

export type Tab = 'aggregate' | 'invites' | 'responses' | 'settings';

const TABS: readonly { readonly kind: Tab; readonly label: string }[] = [
  { kind: 'aggregate', label: '集計' },
  { kind: 'invites', label: '招待' },
  { kind: 'responses', label: '回答一覧' },
  { kind: 'settings', label: '設定' },
];

/** 「招待」のタブは、招待のアンケートだけ */
const tabsOf = (survey: SurveySummary | undefined): typeof TABS =>
  TABS.filter((t) => t.kind !== 'invites' || (survey !== undefined && isInvite(survey)));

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
    isInvite(survey)
      ? el('span', { class: 'meta-item' }, icon('mail', 14), '招待（記名）')
      : el('span', { class: 'meta-item' }, icon('lock', 14), survey.hasPassword ? 'パスワードあり' : 'パスワードなし'),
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

/** 招待：招待した人数と、その状況 */
const inviteTiles = (c: InviteCounts): readonly Tile[] => [
  { label: '招待', value: String(c.total), unit: '人' },
  { label: '未開封', value: String(c.unopened), unit: '人' },
  { label: '回答中', value: String(c.answering), unit: '人' },
  {
    label: '提出済み',
    value: String(c.submitted),
    unit: '人',
    note: c.total === 0 ? undefined : `提出率 ${percent(c.submitted / c.total)}%`,
  },
];

/** 共同回答：回答は 1 件だけ。人数・提出率は、意味がない */
const roomTiles = (counts: RespondentCounts): readonly Tile[] => [
  { label: '共同回答', value: String(counts.total), unit: '件' },
  { label: '状態', value: roomStateLabel(counts) },
];

function tilesOf(survey: SurveySummary | undefined, counts: RespondentCounts): readonly Tile[] {
  if (survey !== undefined && isCollaborative(survey)) return roomTiles(counts);
  if (survey?.invites !== undefined) return inviteTiles(survey.invites);
  return tiles(counts);
}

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
    el(
      'div',
      { class: 'head-row' },
      el('h2', { class: 'page-title', tabindex: '-1' }, title),
      // 招待では、アンケートの URL は入口にならない（招待者ごとの URL で入る）。見つからないアンケートの URL は、渡せない
      survey !== undefined && !isInvite(survey) && copyUrlButton(id, ctx),
    ),
    survey === undefined ? el('p', { class: 'meta' }, el('code', { class: 'code' }, id)) : metaRow(survey),
    counts !== undefined && statTiles(tilesOf(survey, counts)),
    el(
      'div',
      { class: 'tabs-row' },
      el(
        'nav',
        { class: 'tabs', 'aria-label': 'このアンケートの画面' },
        ...tabsOf(survey).map((t) => tab(t.kind, t.label)),
      ),
      survey !== undefined &&
        el(
          'a',
          { class: 'btn ghost sm', href: ctx.client.csvHref(id), download: `${id}.csv` },
          icon('download', 16),
          'CSV をダウンロード',
        ),
    ),
  );
}

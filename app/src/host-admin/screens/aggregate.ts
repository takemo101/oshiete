// 集計：質問ごとに、棒（人数・割合）・平均・中央値・自由記述の一覧。棒は、文字の値つきの `div`（色だけに頼らない・読み上げる）。
import type { OptionTally, QuestionAggregate } from '../api';
import type { AdminContext } from '../context';
import { formatNumber } from '../datetime';
import { el } from '../element';
import { answerStatusLabel } from '../labels';
import { failureBanner, firstFailure, loadingNote } from '../parts/failure-banner';
import { surveyHeader } from '../parts/survey-header';

const people = (count: number): string => `${formatNumber(count)} 人`;

/** 棒 1 本：`role="img"` の行（読み上げは、aria-label の 1 文）。幅は CSSOM で（インラインの style 属性は使わない） */
export function barRow(label: string, fraction: number, valueText: string, detail?: string): HTMLElement {
  const fill = el('span', { class: 'bar-fill' });
  fill.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 1000) / 10}%`;
  return el(
    'div',
    {
      class: 'bar-row',
      role: 'img',
      'aria-label': `${label}：${valueText}${detail === undefined ? '' : `。${detail}`}`,
    },
    el('span', { class: 'bar-label' }, label),
    el('span', { class: 'bar-track' }, fill),
    el('span', { class: 'bar-value num' }, valueText),
    detail !== undefined && el('span', { class: 'bar-detail num' }, detail),
  );
}

function optionBar(o: OptionTally, n: number, maxAverage: number): HTMLElement {
  if (o.averageRank !== null) {
    // 順位：棒は 1 位の人数。平均順位は、補足
    const first = o.first ?? 0;
    return barRow(o.label, n === 0 ? 0 : first / n, `1 位 ${people(first)}`, `平均順位 ${formatNumber(o.averageRank)}`);
  }
  if (o.count !== null) {
    const percent = o.percent ?? (n === 0 ? 0 : Math.round((o.count / n) * 1000) / 10);
    return barRow(o.label, n === 0 ? 0 : o.count / n, `${people(o.count)}（${formatNumber(percent)}%）`);
  }
  const average = o.average ?? 0;
  return barRow(
    o.label,
    maxAverage === 0 ? 0 : average / maxAverage,
    o.average === null ? '—' : `平均 ${formatNumber(o.average)}`,
  );
}

function statList(q: QuestionAggregate): HTMLElement | undefined {
  const stats: [string, number | null][] = [
    ['平均', q.average],
    ['中央値', q.median],
    ['最小', q.min],
    ['最大', q.max],
  ];
  const shown = stats.filter((s): s is [string, number] => s[1] !== null);
  if (shown.length === 0) return undefined;
  return el(
    'dl',
    { class: 'stats' },
    ...shown.map(([name, value]) =>
      el('div', {}, el('dt', {}, name), el('dd', { class: 'num' }, `${formatNumber(value)}${q.unit}`)),
    ),
  );
}

function matrixTable(q: QuestionAggregate): HTMLElement | undefined {
  const first = q.rows[0];
  if (first === undefined) return undefined;
  return el(
    'div',
    { class: 'table-scroll' },
    el(
      'table',
      { class: 'table compact' },
      el('caption', { class: 'sr-only' }, `${q.question}（行 × 列の人数）`),
      el(
        'thead',
        {},
        el('tr', {}, el('th', { scope: 'col' }, ''), ...first.columns.map((c) => el('th', { scope: 'col' }, c.label))),
      ),
      el(
        'tbody',
        {},
        ...q.rows.map((r) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, r.label),
            ...r.columns.map((c) => el('td', { class: 'num' }, people(c.count))),
          ),
        ),
      ),
    ),
  );
}

const KIND_LABEL = { answer: '', other: '「その他」', comment: '補足' } as const;

function listBlock(title: string, items: readonly Node[]): HTMLElement | undefined {
  if (items.length === 0) return undefined;
  return el(
    'div',
    { class: 'block' },
    el('h4', {}, `${title}（${items.length} 件）`),
    el('ul', { class: 'texts' }, ...items),
  );
}

function textItem(respondent: string, tag: string, text: string): HTMLElement {
  return el(
    'li',
    {},
    el('span', { class: 'who' }, `回答者 ${respondent}`),
    tag !== '' && el('span', { class: 'tag' }, tag),
    el('p', { class: 'text' }, text),
  );
}

export function renderQuestion(q: QuestionAggregate): HTMLElement {
  const maxAverage = Math.max(0, ...q.options.map((o) => o.average ?? 0));
  const maxBucket = Math.max(1, ...q.distribution.map((b) => b.count));
  const passes = Object.entries(q.statuses).filter(([status, count]) => status !== 'answered' && count > 0);
  const root = el(
    'section',
    { class: 'card question', 'data-question': q.id },
    q.section !== undefined && el('p', { class: 'row-meta' }, q.section),
    el('h3', {}, q.question),
    el(
      'p',
      { class: 'row-meta num' },
      `回答 ${people(q.n)}`,
      ...passes.map(([status, count]) => ` ・ ${answerStatusLabel(status)} ${people(count)}`),
    ),
  );
  if (q.n === 0 && q.texts.length === 0 && q.notes.length === 0 && q.pins.length === 0) {
    root.append(el('p', { class: 'muted' }, 'まだ、回答がありません。'));
    return root;
  }
  if (q.options.length > 0) {
    root.append(el('div', { class: 'bars' }, ...q.options.map((o) => optionBar(o, q.n, maxAverage))));
  }
  if (q.distribution.length > 0) {
    root.append(
      el(
        'div',
        { class: 'bars' },
        ...q.distribution.map((b) =>
          barRow(
            b.label,
            b.count / maxBucket,
            `${people(b.count)}（${formatNumber(q.n === 0 ? 0 : Math.round((b.count / q.n) * 1000) / 10)}%）`,
          ),
        ),
      ),
    );
  }
  const stats = statList(q);
  if (stats !== undefined) root.append(stats);
  const matrix = matrixTable(q);
  if (matrix !== undefined) root.append(matrix);
  const blocks = [
    listBlock(
      '日付',
      q.values.map((v) => el('li', {}, el('span', { class: 'text' }, v))),
    ),
    listBlock(
      '回答（自由記述）',
      q.texts.map((t) => textItem(t.respondent, KIND_LABEL[t.kind], t.text)),
    ),
    listBlock(
      '案ごとの意見',
      q.notes.map((x) => textItem(x.respondent, x.optionLabel, x.text)),
    ),
    listBlock(
      'ピン',
      q.pins.map((x) => textItem(x.respondent, [x.optionLabel, x.where].filter((s) => s !== '').join('・'), x.text)),
    ),
  ];
  for (const block of blocks) if (block !== undefined) root.append(block);
  return root;
}

export async function mountAggregate(host: HTMLElement, ctx: AdminContext, id: string): Promise<void> {
  host.replaceChildren(el('h2', { tabindex: '-1' }, '集計'), loadingNote());
  const [list, aggregate] = await Promise.all([ctx.client.listSurveys(), ctx.client.aggregate(id)]);
  if (!list.ok) return host.replaceChildren(failureBanner(firstFailure(list.errors)));
  if (!aggregate.ok) {
    return host.replaceChildren(
      surveyHeader(
        id,
        list.value.find((s) => s.id === id),
        'aggregate',
        ctx,
      ),
      failureBanner(firstFailure(aggregate.errors)),
    );
  }
  const { respondents, questions } = aggregate.value;
  host.replaceChildren(
    surveyHeader(
      id,
      list.value.find((s) => s.id === id),
      'aggregate',
      ctx,
    ),
    el(
      'p',
      { class: 'summary num' },
      `回答者 ${people(respondents.total)}（提出 ${respondents.submitted}・途中 ${respondents.partial}）`,
    ),
    questions.length === 0
      ? el('p', { class: 'empty' }, '集計する質問がありません。')
      : el('div', { class: 'stack' }, ...questions.map(renderQuestion)),
  );
}

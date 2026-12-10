// 集計：質問ごとのカード。大きな数字（回答数）・並べ替えた横棒（多い順。1 位は濃く、「その他」は薄く）・分布・自由記述（引用）。
import type { OptionTally, QuestionAggregate } from '../api/aggregate';
import type { SurveySummary } from '../api/survey';
import type { AdminContext } from '../context';
import { formatNumber } from '../datetime';
import { el, on } from '../element';
import { icon } from '../icons';
import { answerStatusLabel, isCollaborative, isImportedResponse, isInvite } from '../labels';
import { quoteText } from '../parts/answer-view';
import { barRow, heatTable, histogram } from '../parts/charts';
import { emptyState } from '../parts/empty-state';
import { failurePanel, firstFailure } from '../parts/failure-banner';
import { skeleton } from '../parts/loading';
import { surveyHeader } from '../parts/survey-header';

const people = (count: number): string => `${formatNumber(count)} 人`;
const share = (count: number, n: number): number => (n === 0 ? 0 : count / n);
const sharePercent = (count: number, n: number): string => formatNumber(Math.round(share(count, n) * 1000) / 10);
const INITIAL_TEXTS = 5;
const MAX_COLUMNS = 12;

const isOther = (o: OptionTally): boolean => o.id === 'other' || o.label === 'その他';

/** 並べる順：選ばれた人数の多い順（同数は、定義の順）。順位は平均順位の小さい順。配分は平均の大きい順。「その他」は、最後 */
function sorted(options: readonly OptionTally[]): readonly OptionTally[] {
  const key = (o: OptionTally): number => {
    if (o.averageRank !== null) return o.averageRank;
    if (o.count !== null) return -o.count;
    return -(o.average ?? 0);
  };
  const regular = options.filter((o) => !isOther(o)).toSorted((a, b) => key(a) - key(b));
  return [...regular, ...options.filter(isOther)];
}

function optionBars(options: readonly OptionTally[], n: number): HTMLElement {
  const list = sorted(options);
  const value = (o: OptionTally): number => (o.averageRank !== null ? (o.first ?? 0) : (o.count ?? o.average ?? 0));
  const max = Math.max(0, ...list.map(value));
  return el(
    'div',
    { class: 'bars' },
    ...list.map((o) => {
      const v = value(o);
      const base = {
        label: o.label,
        empty: v === 0,
        tone: isOther(o) ? ('muted' as const) : v === max && v > 0 ? ('top' as const) : ('mid' as const),
      };
      if (o.averageRank !== null) {
        return barRow({
          ...base,
          fraction: share(o.first ?? 0, n),
          valueText: `1 位 ${people(o.first ?? 0)}`,
          detail: `平均 ${formatNumber(o.averageRank)} 位`,
        });
      }
      if (o.count !== null) {
        const percent = o.percent ?? Number(sharePercent(o.count, n));
        return barRow({
          ...base,
          fraction: share(o.count, n),
          valueText: `${people(o.count)}（${formatNumber(percent)}%）`,
        });
      }
      return barRow({
        ...base,
        fraction: max === 0 ? 0 : v / max,
        valueText: o.average === null ? '—' : `平均 ${formatNumber(o.average)}`,
      });
    }),
  );
}

function distribution(q: QuestionAggregate): HTMLElement {
  const max = Math.max(1, ...q.distribution.map((b) => b.count));
  const peak = Math.max(...q.distribution.map((b) => b.count));
  const text = (count: number): string => `${people(count)}（${sharePercent(count, q.n)}%）`;
  if (q.distribution.length > MAX_COLUMNS) {
    return el(
      'div',
      { class: 'bars' },
      ...q.distribution.map((b) =>
        barRow({
          label: b.label,
          fraction: b.count / max,
          valueText: text(b.count),
          tone: b.count === peak ? 'top' : 'mid',
          empty: b.count === 0,
        }),
      ),
    );
  }
  return histogram(
    q.distribution.map((b) => ({
      label: b.label,
      count: b.count,
      fraction: b.count / max,
      valueText: text(b.count),
      peak: b.count === peak && b.count > 0,
    })),
  );
}

function stats(q: QuestionAggregate): HTMLElement | undefined {
  const items: readonly (readonly [string, number | null])[] = [
    ['平均', q.average],
    ['中央値', q.median],
    ['最小', q.min],
    ['最大', q.max],
  ];
  const shown = items.filter((s): s is readonly [string, number] => s[1] !== null);
  if (shown.length === 0) return undefined;
  return el(
    'dl',
    { class: 'stats' },
    ...shown.map(([name, value], i) =>
      el(
        'div',
        { class: i === 0 ? 'stat stat-main' : 'stat' },
        el('dt', {}, name),
        el('dd', { class: 'num' }, `${formatNumber(value)}${q.unit}`),
      ),
    ),
  );
}

function matrix(q: QuestionAggregate): HTMLElement | undefined {
  if (q.rows.length === 0) return undefined;
  return heatTable(
    `${q.question}（行 × 列の人数）`,
    q.rows.map((r) => ({
      label: r.label,
      cells: r.columns.map((c) => ({ label: c.label, count: c.count, text: people(c.count) })),
    })),
  );
}

interface Quote {
  readonly who: string;
  /** 回答ファイルから取り込んだ回答（`rid` が `imp_`）：印を添える */
  readonly imported: boolean;
  readonly tag: string;
  readonly text: string;
}

const KIND_LABEL = { answer: '', other: '「その他」', comment: '補足' } as const;

/** 自由記述の引用（5 件まで。残りは、開く） */
function quotes(title: string, items: readonly Quote[]): HTMLElement | undefined {
  if (items.length === 0) return undefined;
  const rows = items.map((q, i) =>
    el(
      'li',
      i < INITIAL_TEXTS ? { class: 'quote' } : { class: 'quote', hidden: true },
      quoteText(q.text),
      el(
        'p',
        { class: 'quote-by' },
        q.tag !== '' && el('span', { class: 'tag' }, q.tag),
        el('span', {}, q.who),
        q.imported && el('span', { class: 'chip chip-neutral' }, icon('file', 14), '取り込み'),
      ),
    ),
  );
  const rest = items.length - INITIAL_TEXTS;
  const more = rest > 0 ? el('button', { type: 'button', class: 'btn ghost sm' }, `ほか ${rest} 件を表示`) : undefined;
  if (more !== undefined) {
    on(more, 'click', () => {
      for (const row of rows) row.hidden = false;
      more.remove();
    });
  }
  return el(
    'div',
    { class: 'block' },
    el('h4', {}, title, el('span', { class: 'muted num' }, `　${items.length} 件`)),
    el('ul', { class: 'quotes' }, ...rows),
    more,
  );
}

function passes(q: QuestionAggregate): [string, number][] {
  return Object.entries(q.statuses).filter(([status, count]) => status !== 'answered' && count > 0);
}

/** `collaborative`：共同回答（回答は 1 件。「何人が」ではなく、「共同回答に」書かれたか） */
/** 回答者の呼び方：匿名（ID）・共同回答・招待（記名：サーバーが、名前を入れる） */
export type RespondentStyle = 'anonymous' | 'room' | 'named';

export function renderQuestion(q: QuestionAggregate, index: number, style: RespondentStyle = 'anonymous'): HTMLElement {
  const by = (respondent: string): string =>
    style === 'room' ? '共同回答' : style === 'named' ? respondent : `回答者 ${respondent}`;
  const empty = q.n === 0 && q.texts.length === 0 && q.notes.length === 0 && q.pins.length === 0;
  const root = el(
    'section',
    { class: 'card question', 'data-question': q.id },
    el(
      'div',
      { class: 'question-head' },
      el(
        'h3',
        { class: 'question-title' },
        el('span', { class: 'qnum num', 'aria-hidden': 'true' }, String(index + 1)),
        q.question,
      ),
      el(
        'p',
        { class: 'qcount' },
        ...(style === 'room'
          ? [el('span', {}, q.n > 0 ? '回答あり' : '未回答')]
          : [el('strong', { class: 'num' }, formatNumber(q.n)), el('span', {}, ' 人が回答')]),
      ),
    ),
  );
  const others = passes(q);
  if (others.length > 0) {
    root.append(
      el(
        'p',
        { class: 'passes' },
        ...others.map(([status, count]) => el('span', {}, `${answerStatusLabel(status)} ${people(count)}`)),
      ),
    );
  }
  if (empty) {
    root.append(el('p', { class: 'muted' }, 'まだ、回答がありません。'));
    return root;
  }
  if (q.options.length > 0) root.append(optionBars(q.options, q.n));
  if (q.distribution.length > 0) root.append(distribution(q));
  const summary = stats(q);
  if (summary !== undefined) root.append(summary);
  const grid = matrix(q);
  if (grid !== undefined) root.append(grid);
  const blocks = [
    q.values.length > 0 ? el('ul', { class: 'chips' }, ...q.values.map((v) => el('li', {}, v))) : undefined,
    quotes(
      '回答（自由記述）',
      q.texts.map((t) => ({
        who: by(t.respondent),
        imported: isImportedResponse(t.respondent),
        tag: KIND_LABEL[t.kind],
        text: t.text,
      })),
    ),
    quotes(
      '案ごとの意見',
      q.notes.map((x) => ({
        who: by(x.respondent),
        imported: isImportedResponse(x.respondent),
        tag: x.optionLabel,
        text: x.text,
      })),
    ),
    quotes(
      'ピン',
      q.pins.map((x) => ({
        who: by(x.respondent),
        imported: isImportedResponse(x.respondent),
        tag: x.where.startsWith(x.optionLabel) ? x.where : [x.optionLabel, x.where].filter((s) => s !== '').join('・'),
        text: x.text,
      })),
    ),
  ];
  for (const block of blocks) if (block !== undefined) root.append(block);
  return root;
}

/** 節ごとに見出しを挟んで、質問のカードを並べる */
function questionList(questions: readonly QuestionAggregate[], style: RespondentStyle): HTMLElement {
  const out: HTMLElement[] = [];
  let section: string | undefined;
  questions.forEach((q, i) => {
    if (q.section !== undefined && q.section !== section) out.push(el('p', { class: 'section-title' }, q.section));
    section = q.section;
    out.push(renderQuestion(q, i, style));
  });
  return el('div', { class: 'stack' }, ...out);
}

const styleOf = (summary: SurveySummary | undefined): RespondentStyle =>
  summary === undefined ? 'anonymous' : isCollaborative(summary) ? 'room' : isInvite(summary) ? 'named' : 'anonymous';

export async function mountAggregate(host: HTMLElement, ctx: AdminContext, id: string): Promise<void> {
  host.replaceChildren(el('h2', { class: 'page-title', tabindex: '-1' }, '集計'), skeleton(2));
  const retry = (): void => void mountAggregate(host, ctx, id);
  const [list, aggregate] = await Promise.all([ctx.client.listSurveys(), ctx.client.aggregate(id)]);
  if (!list.ok) return host.replaceChildren(failurePanel(firstFailure(list.errors), retry));
  const summary = list.value.find((s) => s.id === id);
  const header = surveyHeader(id, summary, 'aggregate', ctx);
  if (!aggregate.ok) return host.replaceChildren(header, failurePanel(firstFailure(aggregate.errors), retry));
  const { questions } = aggregate.value;
  host.replaceChildren(
    header,
    questions.length === 0
      ? emptyState('集計する質問がありません', 'このアンケートには、集計できる質問がありません。')
      : questionList(questions, styleOf(summary)),
  );
}

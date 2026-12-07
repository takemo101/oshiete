// 集計の応答の型と parse。
import { asCount, asString, isRecord, oneOf, optionalList, optionalNumber, optionalString, parseList } from './parse';
import { parseCounts, type RespondentCounts } from './survey';

export interface OptionTally {
  readonly id: string;
  readonly label: string;
  readonly count: number | null;
  readonly percent: number | null;
  readonly first: number | null;
  readonly averageRank: number | null;
  readonly average: number | null;
}

export interface DistributionBucket {
  readonly label: string;
  readonly count: number;
}

export interface MatrixRow {
  readonly id: string;
  readonly label: string;
  readonly columns: readonly { readonly id: string; readonly label: string; readonly count: number }[];
}

export type TextKind = 'answer' | 'other' | 'comment';

export interface TextItem {
  readonly respondent: string;
  readonly kind: TextKind;
  readonly text: string;
}

export interface NoteItem {
  readonly respondent: string;
  readonly optionLabel: string;
  readonly text: string;
}

export interface PinItem {
  readonly respondent: string;
  readonly optionLabel: string;
  readonly where: string;
  readonly text: string;
}

export interface QuestionAggregate {
  readonly id: string;
  readonly section: string | undefined;
  readonly type: string;
  readonly question: string;
  readonly n: number;
  readonly statuses: Readonly<Record<string, number>>;
  readonly options: readonly OptionTally[];
  readonly distribution: readonly DistributionBucket[];
  readonly average: number | null;
  readonly median: number | null;
  readonly min: number | null;
  readonly max: number | null;
  readonly unit: string;
  readonly rows: readonly MatrixRow[];
  readonly values: readonly string[];
  readonly texts: readonly TextItem[];
  readonly notes: readonly NoteItem[];
  readonly pins: readonly PinItem[];
}

export interface AggregateResult {
  readonly respondents: RespondentCounts;
  readonly questions: readonly QuestionAggregate[];
}

function parseOption(v: unknown): OptionTally | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const label = asString(v.label) ?? id;
  const count = optionalNumber(v.count);
  const percent = optionalNumber(v.percent);
  const first = optionalNumber(v.first);
  const averageRank = optionalNumber(v.averageRank);
  const average = optionalNumber(v.average);
  if (
    id === undefined ||
    label === undefined ||
    count === undefined ||
    percent === undefined ||
    first === undefined ||
    averageRank === undefined ||
    average === undefined
  ) {
    return undefined;
  }
  return { id, label, count, percent, first, averageRank, average };
}

function parseMatrixRow(v: unknown): MatrixRow | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const label = asString(v.label) ?? id;
  const columns = parseList(v.columns, (c) => {
    if (!isRecord(c)) return undefined;
    const cid = asString(c.id);
    const clabel = asString(c.label) ?? cid;
    const count = asCount(c.count);
    return cid === undefined || clabel === undefined || count === undefined
      ? undefined
      : { id: cid, label: clabel, count };
  });
  return id === undefined || label === undefined || columns === undefined ? undefined : { id, label, columns };
}

function parseText(v: unknown): TextItem | undefined {
  if (!isRecord(v)) return undefined;
  const respondent = asString(v.respondent);
  const text = asString(v.text);
  const kind = oneOf(['answer', 'other', 'comment'] as const, v.kind);
  return respondent === undefined || text === undefined || kind === undefined ? undefined : { respondent, kind, text };
}

function optionLabelOf(v: unknown): string | undefined {
  if (!isRecord(v)) return undefined;
  return asString(v.label) ?? asString(v.id);
}

function parseNote(v: unknown): NoteItem | undefined {
  if (!isRecord(v)) return undefined;
  const respondent = asString(v.respondent);
  const optionLabel = optionLabelOf(v.option);
  const text = asString(v.text);
  return respondent === undefined || optionLabel === undefined || text === undefined
    ? undefined
    : { respondent, optionLabel, text };
}

function parsePin(v: unknown): PinItem | undefined {
  if (!isRecord(v)) return undefined;
  const respondent = asString(v.respondent);
  const optionLabel = optionLabelOf(v.option);
  const where = asString(v.where) ?? '';
  const text = asString(v.text);
  return respondent === undefined || optionLabel === undefined || text === undefined
    ? undefined
    : { respondent, optionLabel, where, text };
}

function parseStatuses(v: unknown): Readonly<Record<string, number>> | undefined {
  if (v === undefined) return {};
  if (!isRecord(v)) return undefined;
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(v)) {
    const count = asCount(value);
    if (count === undefined) return undefined;
    out[key] = count;
  }
  return out;
}

function parseDistribution(v: unknown): readonly DistributionBucket[] | undefined {
  if (v === undefined) return [];
  if (!isRecord(v)) return undefined;
  const buckets: DistributionBucket[] = [];
  for (const [label, value] of Object.entries(v)) {
    const count = asCount(value);
    if (count === undefined) return undefined;
    buckets.push({ label, count });
  }
  const numeric = buckets.every((b) => b.label.trim() !== '' && Number.isFinite(Number(b.label)));
  return numeric ? buckets.toSorted((a, b) => Number(a.label) - Number(b.label)) : buckets;
}

function parseQuestion(v: unknown): QuestionAggregate | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const type = asString(v.type);
  const question = asString(v.question);
  const n = asCount(v.n);
  const section = optionalString(v.section);
  const unit = optionalString(v.unit);
  const statuses = parseStatuses(v.statuses);
  const options = optionalList(v.options, parseOption);
  const distribution = parseDistribution(v.distribution);
  const average = optionalNumber(v.average);
  const median = optionalNumber(v.median);
  const min = optionalNumber(v.min);
  const max = optionalNumber(v.max);
  const rows = optionalList(v.rows, parseMatrixRow);
  const values = optionalList(v.values, asString);
  const texts = optionalList(v.texts, parseText);
  const notes = optionalList(v.notes, parseNote);
  const pins = optionalList(v.pins, parsePin);
  if (
    id === undefined ||
    type === undefined ||
    question === undefined ||
    n === undefined ||
    section === null ||
    unit === null ||
    statuses === undefined ||
    options === undefined ||
    distribution === undefined ||
    average === undefined ||
    median === undefined ||
    min === undefined ||
    max === undefined ||
    rows === undefined ||
    values === undefined ||
    texts === undefined ||
    notes === undefined ||
    pins === undefined
  ) {
    return undefined;
  }
  return {
    id,
    section,
    type,
    question,
    n,
    statuses,
    options,
    distribution,
    average,
    median,
    min,
    max,
    unit: unit ?? '',
    rows,
    values,
    texts,
    notes,
    pins,
  };
}

export function parseAggregate(v: unknown): AggregateResult | undefined {
  if (!isRecord(v)) return undefined;
  const respondents = parseCounts(v.respondents);
  const questions = parseList(v.questions, parseQuestion);
  return respondents === undefined || questions === undefined ? undefined : { respondents, questions };
}

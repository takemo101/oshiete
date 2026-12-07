// 管理 API（`/api/admin/*`）の応答の型と、境界での parse。`unknown` を内側に入れない（`as` は使わない）。
// 形が違う応答は、`undefined`（＝契約違反）にして、呼び出し側が「応答の形が違う」と画面に出す。

export const SHARES = ['distribute', 'collaborate'] as const;
export type Share = (typeof SHARES)[number];

export const STATUSES = ['open', 'closed', 'hidden'] as const;
export type Status = (typeof STATUSES)[number];

export interface RespondentCounts {
  readonly total: number;
  readonly submitted: number;
  readonly partial: number;
}

export interface SurveySummary {
  readonly id: string;
  readonly title: string;
  readonly share: Share;
  readonly status: Status;
  /** 回答者から見た状態（期限切れは `closed`） */
  readonly effectiveStatus: Status;
  readonly expired: boolean;
  readonly deadline: string | null;
  readonly hash: string;
  readonly hasPassword: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly respondents: RespondentCounts;
}

export interface PublishResult {
  readonly url: string;
  readonly hash: string;
  readonly created: boolean;
  /** ランダムに作ったときだけ。1 回だけ見せる */
  readonly password: string | undefined;
}

export interface PasswordResult {
  readonly password: string | undefined;
}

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

export interface DocAnswer {
  readonly id: string;
  readonly section: string | undefined;
  readonly question: string;
  readonly status: string;
  readonly text: string;
  readonly other: string | undefined;
  readonly comment: string | undefined;
  readonly notes: readonly { readonly option: string; readonly text: string }[];
  readonly pins: readonly { readonly where: string; readonly text: string }[];
}

export interface ResponseDoc {
  /** 回答者が自分で書いた名前（任意） */
  readonly respondentName: string | undefined;
  readonly answers: readonly DocAnswer[];
}

export type ResponseStatus = 'submitted' | 'partial';

export interface ResponseRow {
  readonly rid: string;
  readonly status: ResponseStatus;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly doc: ResponseDoc;
  /** 共同回答：書いた人の名前（新しい順・重複なし）。配布では、空 */
  readonly contributors: readonly string[];
}

// ---------- parse の部品 ----------

export const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const asString = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const asCount = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find((x) => x === v);

/** 無い・null は `null`、数値は数値、それ以外（形が違う）は `undefined` */
const optionalNumber = (v: unknown): number | null | undefined =>
  v === undefined || v === null ? null : typeof v === 'number' && Number.isFinite(v) ? v : undefined;
/** 無いときは `undefined`、文字列はそれ。形が違うときは、`null`（呼び出し側で失敗にする） */
const optionalString = (v: unknown): string | undefined | null =>
  v === undefined ? undefined : typeof v === 'string' ? v : null;

function parseList<T>(v: unknown, parse: (x: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: T[] = [];
  for (const item of v) {
    const parsed = parse(item);
    if (parsed === undefined) return undefined;
    out.push(parsed);
  }
  return out;
}

/** 無いときは空。あって形が違うときは `undefined` */
const optionalList = <T>(v: unknown, parse: (x: unknown) => T | undefined): T[] | undefined =>
  v === undefined ? [] : parseList(v, parse);

function parseCounts(v: unknown): RespondentCounts | undefined {
  if (!isRecord(v)) return undefined;
  const total = asCount(v.total);
  const submitted = asCount(v.submitted);
  const partial = asCount(v.partial);
  return total === undefined || submitted === undefined || partial === undefined
    ? undefined
    : { total, submitted, partial };
}

// ---------- ログイン中の管理者 ----------

export const AUTH_MODES = ['basic', 'access'] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

export interface Whoami {
  readonly auth: AuthMode;
  /** ユーザー名・メールアドレス・`token:<クライアント ID>` */
  readonly user: string;
}

export function parseWhoami(v: unknown): Whoami | undefined {
  if (!isRecord(v)) return undefined;
  const auth = oneOf(AUTH_MODES, v.auth);
  const user = asString(v.user);
  return auth === undefined || user === undefined ? undefined : { auth, user };
}

// ---------- 一覧・公開・パスワード ----------

function parseSurveySummary(v: unknown): SurveySummary | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const title = asString(v.title);
  const share = oneOf(SHARES, v.share);
  const status = oneOf(STATUSES, v.status);
  const effectiveStatus = oneOf(STATUSES, v.effectiveStatus);
  const deadline = v.deadline === null ? null : asString(v.deadline);
  const hash = asString(v.hash);
  const createdAt = asString(v.createdAt);
  const updatedAt = asString(v.updatedAt);
  const respondents = parseCounts(v.respondents);
  if (
    id === undefined ||
    title === undefined ||
    share === undefined ||
    status === undefined ||
    effectiveStatus === undefined ||
    deadline === undefined ||
    hash === undefined ||
    typeof v.hasPassword !== 'boolean' ||
    typeof v.expired !== 'boolean' ||
    createdAt === undefined ||
    updatedAt === undefined ||
    respondents === undefined
  ) {
    return undefined;
  }
  return {
    id,
    title,
    share,
    status,
    effectiveStatus,
    expired: v.expired,
    deadline,
    hash,
    hasPassword: v.hasPassword,
    createdAt,
    updatedAt,
    respondents,
  };
}

export const parseSurveyList = (v: unknown): readonly SurveySummary[] | undefined => parseList(v, parseSurveySummary);

/** `{ok:true, password?}`（パスワードは、ランダムに作ったときだけ） */
function parseOkBody(v: unknown): { readonly password: string | undefined } | undefined {
  if (!isRecord(v) || v.ok !== true) return undefined;
  const password = optionalString(v.password);
  return password === null ? undefined : { password };
}

export function parsePublishResult(v: unknown): PublishResult | undefined {
  const base = parseOkBody(v);
  if (base === undefined || !isRecord(v)) return undefined;
  const url = asString(v.url);
  const hash = asString(v.hash);
  if (url === undefined || hash === undefined || typeof v.created !== 'boolean') return undefined;
  return { url, hash, created: v.created, password: base.password };
}

export const parsePasswordResult = (v: unknown): PasswordResult | undefined => parseOkBody(v);

/** 状態の変更・削除の応答（中身は使わない。`ok:true` だけ確かめる） */
export const parseAck = (v: unknown): true | undefined => (isRecord(v) && v.ok === true ? true : undefined);

// ---------- 集計 ----------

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

// ---------- 回答の一覧 ----------

function parseNotes(v: unknown): { readonly option: string; readonly text: string }[] | undefined {
  if (v === undefined) return [];
  if (!isRecord(v)) return undefined;
  const out: { option: string; text: string }[] = [];
  for (const [option, text] of Object.entries(v)) {
    if (typeof text !== 'string') return undefined;
    out.push({ option, text });
  }
  return out;
}

function parseDocAnswer(v: unknown): DocAnswer | undefined {
  if (!isRecord(v)) return undefined;
  const id = asString(v.id);
  const question = asString(v.question);
  const status = asString(v.status);
  const text = optionalString(v.text);
  const section = optionalString(v.section);
  const other = optionalString(v.other);
  const comment = optionalString(v.comment);
  const notes = parseNotes(v.notes);
  const pins = optionalList(v.pins, (p) => {
    if (!isRecord(p)) return undefined;
    const pinText = asString(p.text);
    const where = asString(p.where) ?? '';
    return pinText === undefined ? undefined : { where, text: pinText };
  });
  if (
    id === undefined ||
    question === undefined ||
    status === undefined ||
    text === null ||
    section === null ||
    other === null ||
    comment === null ||
    notes === undefined ||
    pins === undefined
  ) {
    return undefined;
  }
  return { id, section, question, status, text: text ?? '', other, comment, notes, pins };
}

function parseResponseDoc(v: unknown): ResponseDoc | undefined {
  if (!isRecord(v)) return undefined;
  const answers = parseList(v.answers, parseDocAnswer);
  const respondentName = isRecord(v.respondent) ? asString(v.respondent.name) : undefined;
  return answers === undefined ? undefined : { respondentName, answers };
}

function parseResponseRow(v: unknown): ResponseRow | undefined {
  if (!isRecord(v)) return undefined;
  const rid = asString(v.rid);
  const status = oneOf(['submitted', 'partial'] as const, v.status);
  const updatedAt = asString(v.updatedAt);
  const submittedAt = v.submittedAt === null || v.submittedAt === undefined ? null : asString(v.submittedAt);
  const doc = parseResponseDoc(v.doc);
  // 共同回答だけが持つ。無い・形が違うときは、空（これだけで、一覧を失敗にしない）
  const contributors = Array.isArray(v.contributors)
    ? v.contributors.filter((name): name is string => typeof name === 'string' && name !== '')
    : [];
  return rid === undefined ||
    status === undefined ||
    updatedAt === undefined ||
    submittedAt === undefined ||
    doc === undefined
    ? undefined
    : { rid, status, updatedAt, submittedAt, doc, contributors };
}

export function parseResponses(v: unknown): readonly ResponseRow[] | undefined {
  return isRecord(v) ? parseList(v.responses, parseResponseRow) : undefined;
}

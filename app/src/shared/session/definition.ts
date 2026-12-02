// AI が足す定義（append・addOptions）の合成。生の定義（`SurveyJson`）に足して、`parseSurvey` で検査し、通ったものだけを返す。
// 検査に落ちたら、何も返さない（呼び出し元は、元の定義のまま）。失敗は、path を「入力の側」（append[0]…・addOptions[0]…）へ直した `SessionError`。
import { isObject, type JsonObject } from '../json';
import { fail, ok, type Result } from '../result';
import {
  COMPARE_MAX_OPTIONS,
  type CompareQuestion,
  parseSurvey,
  questionIndex,
  type Survey,
  type SurveyIssue,
} from '../survey';
import type { SessionError } from './errors';

/** intent など AI 専用のキーを含む、生の定義（`survey.json` の中身。画像は data URI に埋め込み済み） */
export type SurveyJson = JsonObject;

/** 定義の生の JSON と、それを検査した `Survey`（同じ定義の 2 つの姿） */
export interface Definition {
  readonly raw: SurveyJson;
  readonly survey: Survey;
}

/** 生の JSON が定義（オブジェクト）なら、それを返す（`parseSurvey` の前に、型を絞る） */
export const asSurveyJson = (raw: unknown): SurveyJson | undefined => (isObject(raw) ? raw : undefined);

/** 節の一覧（`questions` だけの定義は、1 つの節として） */
const sectionsOf = (raw: SurveyJson): readonly unknown[] =>
  Array.isArray(raw.sections) ? raw.sections : [{ questions: raw.questions }];

/** 定義の、いまの round（節の `round` の最大。なければ 1） */
export function currentRound(survey: Survey): number {
  return Math.max(1, ...survey.sections.map((s) => s.round ?? 1));
}

/** id の質問が compare の質問なら、それ。なければ、`unknown-question`・`not-compare` の失敗 */
export function compareQuestion(survey: Survey, id: string): Result<CompareQuestion, SessionError> {
  const q = questionIndex(survey).get(id);
  if (q === undefined) return fail({ kind: 'unknown-question', question: id });
  if (q.type !== 'compare') return fail({ kind: 'not-compare', question: id });
  return ok(q);
}

export interface Appended extends Definition {
  /** 足した節の round */
  readonly round: number;
  readonly sections: number;
  /** 新しく増えた質問の id（info も含む。定義の順） */
  readonly ids: readonly string[];
  readonly warnings: readonly SurveyIssue[];
}

/** 検査のメッセージの `sections[N]` を、足した節の番号（`append[N]`）に直す（元の定義の節は、そのまま） */
const remapSection = (path: string, offset: number): string =>
  path.replace(/^sections\[(\d+)\]/, (whole, i: string) =>
    Number(i) >= offset ? `append[${Number(i) - offset}]` : whole,
  );

/** 節を足した定義（検査しない。`questions` だけの定義は、節の定義になる）。足した節に、round が付く */
export function withSections(raw: SurveyJson, append: readonly JsonObject[], round: number): SurveyJson {
  const withoutQuestions = Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'questions'));
  return { ...withoutQuestions, sections: [...sectionsOf(raw), ...append.map((s) => ({ ...s, round }))] };
}

/** 足す節に、すでに使われている質問 id があれば、その場所（`append[0].questions[1](id).id`）つきで返す */
function reusedQuestionIds(added: readonly JsonObject[], used: ReadonlySet<string>): SessionError[] {
  const errors: SessionError[] = [];
  added.forEach((section, i) => {
    const questions = Array.isArray(section.questions) ? section.questions : [];
    questions.forEach((q, j) => {
      if (isObject(q) && typeof q.id === 'string' && used.has(q.id)) {
        errors.push({ kind: 'question-id-reused', path: `append[${i}].questions[${j}](${q.id}).id`, id: q.id });
      }
    });
  });
  return errors;
}

/** 節を足す。質問 id・節 id は、これまでに使ったものと重ねられない。足した節には、round（いまの最大 + 1）が付く */
export function appendSections(current: Definition, append: readonly JsonObject[]): Result<Appended, SessionError> {
  const offset = current.survey.sections.length;
  const round = currentRound(current.survey) + 1;
  const trial = withSections(current.raw, append, round);

  const used = new Set(current.survey.questions.map((q) => q.id));
  const errors: SessionError[] = reusedQuestionIds(append, used);
  const covered = new Set(errors.flatMap((e) => (e.kind === 'question-id-reused' ? [e.path] : [])));

  const parsed = parseSurvey(trial);
  if (!parsed.ok) {
    for (const issue of parsed.errors) {
      const path = remapSection(issue.path, offset);
      if (!covered.has(path)) errors.push({ kind: 'invalid-definition', path, message: issue.message });
    }
    return fail(...errors);
  }
  // 節の id も、重ねない（画面が、節を区別するのに使う）
  const seen = new Set<string>();
  parsed.value.survey.sections.forEach((section, i) => {
    if (seen.has(section.id) && i >= offset) {
      errors.push({ kind: 'section-id-reused', path: `append[${i - offset}]`, id: section.id });
    }
    seen.add(section.id);
  });
  if (errors.length > 0) return fail(...errors);

  const { survey, warnings } = parsed.value;
  return ok({
    raw: trial,
    survey,
    round,
    sections: append.length,
    ids: survey.questions.filter((q) => !used.has(q.id)).map((q) => q.id),
    warnings: warnings.map((w) => ({ path: remapSection(w.path, offset), message: w.message })),
  });
}

/* ---------- addOptions ---------- */

export interface OptionAddition {
  readonly question: string;
  readonly options: readonly JsonObject[];
}

export interface OptionsAdded extends Definition {
  /** 質問ごとに、足した案の id と、足したあとの案の数（足した順） */
  readonly added: readonly { readonly question: string; readonly ids: readonly string[]; readonly total: number }[];
  readonly warnings: readonly SurveyIssue[];
}

/** 定義の質問（節の中でも、トップレベルの `questions` でも）を、id で見つけて、`fn` で置き換える */
function replaceQuestion(raw: SurveyJson, id: string, fn: (q: JsonObject) => JsonObject): SurveyJson {
  const mapList = (list: unknown): unknown =>
    Array.isArray(list) ? list.map((q) => (isObject(q) && q.id === id ? fn(q) : q)) : list;
  if (Array.isArray(raw.sections)) {
    return { ...raw, sections: raw.sections.map((s) => (isObject(s) ? { ...s, questions: mapList(s.questions) } : s)) };
  }
  return { ...raw, questions: mapList(raw.questions) };
}

/** compare の質問に案を足した定義（検査しない）。同じ質問に続けて足してもよい（足した順） */
export function withOptions(raw: SurveyJson, additions: readonly OptionAddition[]): SurveyJson {
  return additions.reduce(
    (cur, a) =>
      replaceQuestion(cur, a.question, (q) => ({
        ...q,
        options: [...(Array.isArray(q.options) ? q.options : []), ...a.options],
      })),
    raw,
  );
}

/** 検査の path `sections[0].questions[1](ui).options[2].…` を、`addOptions[0].options[0].…` に直す（足した案より前の案は、そのまま） */
function remapAddition(
  path: string,
  firstIndex: ReadonlyMap<string, number>,
  base: ReadonlyMap<string, number>,
): string {
  const m = /^(?:sections\[\d+\]\.)?questions\[\d+\]\(([^)]*)\)(.*)$/.exec(path);
  const qid = m?.[1];
  const i = qid === undefined ? undefined : firstIndex.get(qid);
  if (m === null || qid === undefined || i === undefined) return path;
  const tail = (m[2] ?? '').replace(/^\.options\[(\d+)\]/, (whole, k: string) => {
    const shifted = Number(k) - (base.get(qid) ?? 0);
    return shifted >= 0 ? `.options[${shifted}]` : whole;
  });
  return `addOptions[${i}]${tail}`;
}

/**
 * compare の質問に、案を足す。compare の質問だけ・新しい案の id は既存と重ならない・合計 8 案まで。
 * 同じ質問に、続けて足してもよい（足した順に、案の数を数える）。
 */
export function addOptionsTo(
  current: Definition,
  additions: readonly OptionAddition[],
): Result<OptionsAdded, SessionError> {
  const errors: SessionError[] = [];
  const known = new Map<string, Set<string>>(); // 質問 id → 案の id（足した分を含む）
  const base = new Map<string, number>(); // 質問 id → 足す前の案の数
  const firstIndex = new Map<string, number>(); // 質問 id → 最初に足した addOptions の番号
  const added = new Map<string, string[]>();

  additions.forEach((addition, i) => {
    const found = compareQuestion(current.survey, addition.question);
    if (!found.ok) {
      errors.push(...found.errors);
      return;
    }
    const q = found.value;
    const ids = known.get(q.id) ?? new Set<string>(q.options.map((o) => o.id));
    if (!known.has(q.id)) {
      known.set(q.id, ids);
      base.set(q.id, q.options.length);
      firstIndex.set(q.id, i);
    }
    const fresh: string[] = [];
    addition.options.forEach((o, k) => {
      if (typeof o.id !== 'string') return;
      if (ids.has(o.id)) {
        errors.push({ kind: 'option-id-reused', path: `addOptions[${i}].options[${k}].id`, question: q.id, id: o.id });
      }
      ids.add(o.id);
      fresh.push(o.id);
    });
    const total = ids.size;
    if (total > COMPARE_MAX_OPTIONS)
      errors.push({ kind: 'too-many-options', question: q.id, total, max: COMPARE_MAX_OPTIONS });
    added.set(q.id, [...(added.get(q.id) ?? []), ...fresh]);
  });
  if (errors.length > 0) return fail(...errors);

  const raw = withOptions(current.raw, additions);
  const parsed = parseSurvey(raw);
  if (!parsed.ok) {
    return fail(
      ...parsed.errors.map<SessionError>((e) => ({
        kind: 'invalid-definition',
        path: remapAddition(e.path, firstIndex, base),
        message: e.message,
      })),
    );
  }
  const { survey, warnings } = parsed.value;
  return ok({
    raw,
    survey,
    added: [...added].map(([question, ids]) => ({ question, ids, total: known.get(question)?.size ?? ids.length })),
    warnings: warnings.map((w) => ({ path: remapAddition(w.path, firstIndex, base), message: w.message })),
  });
}

/** AI の返信（`apply`）のうち、定義を変える部分 */
export interface DefinitionChange {
  readonly append?: readonly JsonObject[];
  readonly addOptions?: readonly OptionAddition[];
  /**
   * `append`・`addOptions` の、画像を埋め込む前の形（相対パスのまま）。あれば、埋め込み前の定義（`source`）には、こちらを足す（ハッシュを、オフラインの build と同じ値にするため）。
   * `addOptions` は、`addOptions` と同じ並び（同じ数）
   */
  readonly original?: { readonly append?: readonly JsonObject[]; readonly addOptions?: readonly OptionAddition[] };
}

/** 定義の 3 つの姿：画面に渡す定義（`raw`）・埋め込み前の定義（`source`）・検査済みの `survey` */
export interface DefinitionParts extends Definition {
  readonly source: SurveyJson;
}

export interface Revision extends DefinitionParts {
  readonly appended: Pick<Appended, 'round' | 'sections' | 'ids'> | null;
  readonly addedOptions: OptionsAdded['added'] | null;
  readonly warnings: readonly SurveyIssue[];
}

/**
 * 定義を変える：節を足してから、案を足す。両方の問題を、まとめて返す（通らなければ、何も返さない）。
 * 埋め込み前の定義（`source`）にも、同じ変更を足す。
 */
export function reviseDefinition(current: DefinitionParts, change: DefinitionChange): Result<Revision, SessionError> {
  const appended = change.append === undefined ? undefined : appendSections(current, change.append);
  const base = appended?.ok ? appended.value : current;
  const added = change.addOptions === undefined ? undefined : addOptionsTo(base, change.addOptions);
  const errors = [...(appended?.ok === false ? appended.errors : []), ...(added?.ok === false ? added.errors : [])];
  if (errors.length > 0) return fail(...errors);
  const definition = added?.ok ? added.value : appended?.ok ? appended.value : current;

  let source = current.source;
  if (appended?.ok && change.append) {
    source = withSections(source, change.original?.append ?? change.append, appended.value.round);
  }
  if (added?.ok && change.addOptions) {
    source = withOptions(source, change.original?.addOptions ?? change.addOptions);
  }
  return ok({
    raw: definition.raw,
    source,
    survey: definition.survey,
    appended: appended?.ok
      ? { round: appended.value.round, sections: appended.value.sections, ids: appended.value.ids }
      : null,
    addedOptions: added?.ok ? added.value.added : null,
    warnings: [...(appended?.ok ? appended.value.warnings : []), ...(added?.ok ? added.value.warnings : [])],
  });
}

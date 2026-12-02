// 定義（survey.json）の検査。AI が書く「未信頼の入力」を、検査済みの `Survey` にする（境界は、ここ 1 つ）。
// エラー文は、旧実装（core.js の normalizeSurvey）と同じ。
import { asSectionId, parseQuestionId, parseSurveyId } from '../ids';
import { asList, isInteger, isObject, isString, type JsonObject, pick } from '../json';
import { fail, ok, type Result } from '../result';
import { type ConditionScope, parseCondition } from './condition';
import { minutesFor } from './estimate';
import { IssueCollector } from './issues';
import { kinds, type QuestionKind } from './kinds';
import type {
  Condition,
  Layout,
  ParsedSurvey,
  Question,
  QuestionBase,
  QuestionType,
  Section,
  Survey,
  SurveyIssue,
} from './types';
import { QUESTION_TYPES } from './types';

const LAYOUTS: readonly Layout[] = ['question', 'section', 'all'];
const MAX_QUESTIONS_ADVISED = 40;
const MAX_MINUTES_ADVISED = 20;
const REQUIRED_RATIO_ADVISED = 0.7;

export interface SurveyInspection {
  readonly result: Result<Survey, SurveyIssue>;
  /** 成功でも失敗でも返す（CLI の `check` が、両方を見せる） */
  readonly warnings: readonly SurveyIssue[];
}

/** 検査して、`Survey`（または、見つけた問題のすべて）と、警告を返す */
export function inspectSurvey(input: unknown): SurveyInspection {
  const e = new IssueCollector();
  if (!isObject(input)) {
    e.error('', '定義が JSON のオブジェクトではありません');
    return { result: fail(...e.errors), warnings: e.warnings };
  }
  const raw = input;

  const id = parseSurveyId(raw.id);
  if (!id.ok) e.error('id', id.errors.join(''));
  if (!isString(raw.title) || !raw.title.trim()) e.error('title', '必須です');
  const layout = pick(raw.layout, LAYOUTS);
  if (raw.layout !== undefined && raw.layout !== null && !layout)
    e.error('layout', 'question / section / all のどれか');

  const rawSections: readonly unknown[] =
    asList(raw.sections) ?? (asList(raw.questions) ? [{ questions: raw.questions }] : []);
  if (!rawSections.length) e.error('sections', '質問がありません（sections か questions が必要です）');

  // 参照先の検査のため、先に全 id を集める
  const all = new Set<string>();
  for (const s of rawSections) {
    if (!isObject(s)) continue;
    for (const q of asList(s.questions) ?? []) if (isObject(q) && isString(q.id)) all.add(q.id);
  }

  const seen = new Set<string>();
  const before = new Set<string>();
  const sections: Section[] = [];
  rawSections.forEach((rs, si) => {
    const sp = `sections[${si}]`;
    if (!isObject(rs)) {
      e.error(sp, 'オブジェクトではありません');
      return;
    }
    const sectionId = asSectionId(isString(rs.id) && rs.id ? rs.id : `s${si + 1}`);
    const sectionScope: ConditionScope = { all, before, self: null };
    const showIf = rs.showIf == null ? undefined : parseCondition(rs.showIf, `${sp}.showIf`, sectionScope, e);
    const rawQuestions = asList(rs.questions);
    if (!rawQuestions?.length) e.error(`${sp}.questions`, '質問がありません');
    const questions: Question[] = [];
    (rawQuestions ?? []).forEach((rq, qi) => {
      const qp = `${sp}.questions[${qi}]${isObject(rq) && rq.id ? `(${String(rq.id)})` : ''}`;
      const parsed = parseQuestion(rq, qp, sectionId, { all, before }, e);
      if (!parsed) return;
      if (seen.has(parsed.id)) e.error(`${qp}.id`, `"${parsed.id}" が重複しています`);
      seen.add(parsed.id);
      before.add(parsed.id);
      if (parsed.question) questions.push(parsed.question);
    });
    sections.push({
      id: sectionId,
      title: isString(rs.title) ? rs.title : '',
      description: isString(rs.description) ? rs.description : '',
      showIf,
      round: isInteger(rs.round) ? rs.round : undefined,
      questions,
    });
  });

  const questions = sections.flatMap((s) => s.questions);
  const answerable = questions.filter((q) => kinds[q.type].answerable);
  if (!answerable.length && !e.failed) e.error('sections', '答える質問がありません（info だけです）');
  if (answerable.length > MAX_QUESTIONS_ADVISED) {
    e.warn(
      'sections',
      `質問が ${answerable.length} 問あります。${MAX_QUESTIONS_ADVISED} 問を超えると、途中でやめる人が増えます`,
    );
  }
  const given = typeof raw.estimateMinutes === 'number' ? raw.estimateMinutes : null;
  const minutes = given ?? minutesFor(questions);
  if (minutes > MAX_MINUTES_ADVISED && given === null) {
    e.warn(
      'sections',
      `所要時間の見込みが約 ${minutes} 分です。${MAX_MINUTES_ADVISED} 分以内を目安に、分けることを考えてください`,
    );
  }
  if (
    answerable.length >= 5 &&
    answerable.filter((q) => q.required).length / answerable.length > REQUIRED_RATIO_ADVISED
  ) {
    e.warn('sections', '必須の質問が多すぎます（答えにくい質問は、必須にしない方が回答が集まります）');
  }

  if (!id.ok || e.failed) return { result: fail(...e.errors), warnings: e.warnings };
  const survey: Survey = {
    format: 'oshiete.survey/1',
    id: id.value,
    title: String(raw.title),
    description: isString(raw.description) ? raw.description : '',
    version: raw.version != null ? String(raw.version) : '1',
    round: isInteger(raw.round) ? raw.round : 1,
    parent: parseParent(raw.parent),
    returnTo: isString(raw.returnTo) ? raw.returnTo : '',
    thanks: isString(raw.thanks) ? raw.thanks : '',
    layout: layout ?? 'question',
    theme: { accent: isObject(raw.theme) && isString(raw.theme.accent) ? raw.theme.accent : undefined },
    comments: raw.comments !== false,
    askRespondent: raw.askRespondent !== false,
    estimateMinutes: given,
    sections,
    questions,
  };
  return { result: ok(survey), warnings: e.warnings };
}

/** 検査して `Survey` にする。警告は、成功のときの `warnings` に入る */
export function parseSurvey(raw: unknown): Result<ParsedSurvey, SurveyIssue> {
  const { result, warnings } = inspectSurvey(raw);
  return result.ok ? ok({ survey: result.value, warnings }) : result;
}

function parseParent(v: unknown): Survey['parent'] {
  return isObject(v) && isString(v.id) ? { id: v.id, round: isInteger(v.round) ? v.round : 1 } : undefined;
}

const isQuestionType = (v: unknown): v is QuestionType => pick(v, QUESTION_TYPES) !== undefined;

interface ParsedQuestion {
  readonly id: string;
  /** 項目に誤りがあるときは undefined（誤りは `e` に集めた） */
  readonly question: Question | undefined;
}

/** 質問 1 つ。id・type が使えないときは undefined（以降の検査をしない） */
function parseQuestion(
  rq: unknown,
  qp: string,
  sectionId: Section['id'],
  scope: Pick<ConditionScope, 'all' | 'before'>,
  e: IssueCollector,
): ParsedQuestion | undefined {
  if (!isObject(rq)) {
    e.error(qp, 'オブジェクトではありません');
    return undefined;
  }
  const id = parseQuestionId(rq.id);
  if (!id.ok) {
    e.error(`${qp}.id`, id.errors.join(''));
    return undefined;
  }
  const type = rq.type;
  if (!isQuestionType(type)) {
    e.error(`${qp}.type`, `"${String(type)}" は未対応です（${QUESTION_TYPES.join(' / ')}）`);
    return undefined;
  }
  const kind: QuestionKind<Question> = kinds[type];
  return { id: id.value, question: parseKnownQuestion(rq, qp, id.value, sectionId, kind, scope, e) };
}

function parseKnownQuestion(
  rq: JsonObject,
  qp: string,
  id: QuestionBase['id'],
  sectionId: Section['id'],
  kind: QuestionKind<Question>,
  scope: Pick<ConditionScope, 'all' | 'before'>,
  e: IssueCollector,
): Question | undefined {
  const title = isString(rq.title) ? rq.title : '';
  const description = isString(rq.description) ? rq.description : '';
  if (kind.answerable && !title.trim()) e.error(`${qp}.title`, '質問文が必要です');
  if (rq.recommended != null && !kind.recommendable)
    e.error(`${qp}.recommended`, 'single / multi / compare だけで使えます');

  const required = kind.answerable && rq.required === true;
  const showIf: Condition | undefined =
    rq.showIf == null ? undefined : parseCondition(rq.showIf, `${qp}.showIf`, { ...scope, self: id }, e);
  const common: QuestionBase = {
    id,
    sectionId,
    title,
    description,
    required,
    allowPass: kind.answerable && (rq.allowPass != null ? rq.allowPass === true : !required),
    comment: kind.answerable && (rq.comment != null ? rq.comment === true : kind.commentByDefault),
    showIf,
    intent: isString(rq.intent) ? rq.intent : undefined,
  };
  const parsed = kind.parse(rq, common, qp, e);
  if (parsed.ok) return parsed.value;
  for (const issue of parsed.errors) e.error(issue.path, issue.message);
  return undefined;
}

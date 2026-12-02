// 回答ファイル（.json / .md）→ AnswersDoc。回答ファイルは、境界（顧客の手元・AI が渡す）なので、`unknown` から検査して作る。
// 後方互換の入口：版が変わるときは、ここに `upgradeAnswersDoc`（v1 → v2）を 1 か所だけ置く（docs/design-principles.md の 7）。
import { parseOptionId, toPercent } from '../ids';
import { asList, isFiniteNumber, isInteger, isObject, isString, pick } from '../json';
import { fail, ok, type Result } from '../result';
import { ANSWERS_FORMAT, tally } from './doc';
import { ANSWER_STATUSES, type AnswerEntry, type AnswersDoc, type AnswerValue, type Pin } from './types';

const DATA_BLOCK = /^(`{3,})json oshiete-answers[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/m;

const NOT_ANSWERS_FILE = `oshiete の回答ファイルではありません（format が ${ANSWERS_FORMAT} ではありません）`;

/** .json の回答ファイルも、.md の回答ファイル（末尾の構造化データ）も読む */
export function parseAnswersFile(text: string): Result<AnswersDoc, string> {
  const body = text.replace(/^\ufeff/, '');
  let raw: unknown;
  try {
    if (body.trimStart().startsWith('{')) raw = JSON.parse(body);
    else {
      const m = DATA_BLOCK.exec(body);
      if (!m) return fail('回答ファイルの中に、構造化データ（json oshiete-answers）が見つかりません');
      raw = JSON.parse(m[2] ?? '');
    }
  } catch (err) {
    // 境界での失敗（JSON として読めない）は、想定内のエラーとして返す
    return fail(`回答ファイルの JSON を読めません: ${err instanceof Error ? err.message : String(err)}`);
  }
  return parseAnswersDoc(raw);
}

/** 回答ファイルの中身（JSON を読んだあとの値）を検査して、`AnswersDoc` にする */
export function parseAnswersDoc(raw: unknown): Result<AnswersDoc, string> {
  if (!isObject(raw) || raw.format !== ANSWERS_FORMAT || !Array.isArray(raw.answers)) return fail(NOT_ANSWERS_FILE);
  const answers: AnswerEntry[] = [];
  for (const [i, item] of raw.answers.entries()) {
    const entry = parseEntry(item);
    if (!entry) return fail(`answers[${i}]: id と type（どちらも文字列）が必要です`);
    answers.push(entry);
  }
  const survey = isObject(raw.survey) ? raw.survey : {};
  const progress = isObject(raw.progress) ? raw.progress : {};
  const count = (k: string): number => (isFiniteNumber(progress[k]) ? progress[k] : 0);
  const counts = tally(answers.map((e) => e.status));
  const hasProgress = isObject(raw.progress);
  return ok({
    format: ANSWERS_FORMAT,
    survey: {
      id: isString(survey.id) ? survey.id : '',
      title: isString(survey.title) ? survey.title : '',
      round: isInteger(survey.round) ? survey.round : 1,
      hash: isString(survey.hash) && survey.hash ? survey.hash : undefined,
      version: isString(survey.version) ? survey.version : undefined,
    },
    respondent: isObject(raw.respondent) && isString(raw.respondent.name) ? { name: raw.respondent.name } : undefined,
    status: raw.status === 'complete' ? 'complete' : 'partial',
    progress: hasProgress
      ? {
          total: count('total'),
          requiredMissing: count('requiredMissing'),
          answered: count('answered'),
          unknown: count('unknown'),
          declined: count('declined'),
          partial: count('partial'),
          unanswered: count('unanswered'),
          skipped: count('skipped'),
        }
      : { total: answers.length - counts.skipped, requiredMissing: 0, ...counts },
    startedAt: isString(raw.startedAt) ? raw.startedAt : undefined,
    updatedAt: isString(raw.updatedAt) ? raw.updatedAt : undefined,
    exportedAt: isString(raw.exportedAt) ? raw.exportedAt : '',
    answers,
  });
}

function parseEntry(item: unknown): AnswerEntry | undefined {
  if (!isObject(item) || !isString(item.id) || !isString(item.type)) return undefined;
  const notes = parseNotes(item.notes);
  const pins = parsePins(item.pins);
  return {
    id: item.id,
    section: isString(item.section) ? item.section : undefined,
    type: item.type,
    question: isString(item.question) ? item.question : '',
    status: pick(item.status, ANSWER_STATUSES) ?? 'unanswered',
    value: parseValue(item.value),
    text: isString(item.text) ? item.text : undefined,
    invalid: isString(item.invalid) ? item.invalid : undefined,
    other: isString(item.other) ? item.other : undefined,
    comment: isString(item.comment) ? item.comment : undefined,
    notes,
    pins,
  };
}

const isScalar = (v: unknown): v is string | number => isString(v) || isFiniteNumber(v);

function parseValue(v: unknown): AnswerValue | undefined {
  if (isScalar(v)) return v;
  const list = asList(v);
  if (list) return list.every(isString) ? list : undefined;
  if (isObject(v)) {
    const out: Record<string, string | number | readonly string[]> = {};
    for (const [k, x] of Object.entries(v)) {
      const inner = asList(x);
      if (isScalar(x)) out[k] = x;
      else if (inner?.every(isString)) out[k] = inner;
    }
    return out;
  }
  return undefined;
}

function parseNotes(v: unknown): Record<string, string> | undefined {
  if (!isObject(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) if (isString(x)) out[k] = x;
  return out;
}

function parsePins(v: unknown): (Pin & { readonly where: string })[] | undefined {
  const list = asList(v);
  if (!list) return undefined;
  const pins: (Pin & { readonly where: string })[] = [];
  for (const p of list) {
    if (!isObject(p) || !isString(p.text)) continue;
    const opt = parseOptionId(p.opt);
    if (!opt.ok) continue;
    pins.push({
      opt: opt.value,
      block: isInteger(p.block) && p.block >= 0 ? p.block : 0,
      x: toPercent(Number(p.x)),
      y: toPercent(Number(p.y)),
      text: p.text,
      where: isString(p.where) ? p.where : '',
    });
  }
  return pins;
}

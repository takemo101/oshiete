// 契約テスト（docs/design-principles.md の 7）：試作（vanilla JS 版。削除済み）が作った実物を、今の実装で読める・同じ結果を出せること。
// fixtures を作り直す（＝形式を変える）PR は、ここが赤くなる。
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { AnswerSheet } from '../../src/shared';
import {
  buildAnswersDoc,
  computeVisible,
  estimateMinutes,
  formatIssue,
  hashSurvey,
  importAnswers,
  inspectSurvey,
  parseAnswersFile,
  stripForCustomer,
  toAnswersFile,
  toCSV,
  usesMermaid,
} from '../../src/shared';
import { surveyOf } from './builders';

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
const json = (name: string) => JSON.parse(fixture(name));
const roundTrip = (v: unknown) => JSON.parse(JSON.stringify(v));

const rawSurvey = json('survey.v1.json');
const state: AnswerSheet = json('state.v1.json');
const legacy = json('legacy.v1.json');

describe('定義 survey.v1.json（旧実装が検査した定義）', () => {
  test('検査に通り、警告も旧実装と同じ', () => {
    const r = inspectSurvey(rawSurvey);
    expect(r.result.ok ? [] : r.result.errors.map(formatIssue)).toEqual([]);
    expect(r.warnings.map(formatIssue)).toEqual(legacy.warnings);
  });

  test('ハッシュは、旧実装の値と同じ（顧客の手元の古い HTML の回答を読める）', () => {
    expect(hashSurvey(rawSurvey)).toBe(legacy.hash);
    expect(hashSurvey(legacy.stripped)).toBe(legacy.hash);
  });

  test('顧客向けの投影・mermaid の判定・所要時間・表示の判定が、旧実装と同じ', () => {
    expect(stripForCustomer(rawSurvey)).toEqual(legacy.stripped);
    expect(usesMermaid(rawSurvey)).toBe(legacy.usesMermaid);
    const survey = surveyOf(rawSurvey);
    expect(estimateMinutes(survey)).toBe(legacy.estimateMinutes);
    expect(computeVisible(survey, state)).toEqual(legacy.visible);
  });

  test('顧客向けの定義も、そのまま検査に通る（画面が受け取る形）', () => {
    expect(inspectSurvey(legacy.stripped).result.ok).toBe(true);
  });
});

describe('回答ファイル answers.v1.*（旧実装が書き出した実物）', () => {
  const survey = surveyOf(rawSurvey);

  test('同じ回答シートから、同じ回答ファイル（.md・.json・.csv）を書き出す', () => {
    const doc = buildAnswersDoc(survey, state, { hash: legacy.hash, now: legacy.now });
    expect(roundTrip(doc)).toEqual(json('answers.v1.json'));
    expect(toAnswersFile(survey, doc)).toBe(fixture('answers.v1.md'));
    expect(toAnswersFile(undefined, doc)).toBe(fixture('answers.v1.no-survey.md'));
    // CSV は、旧実装の 6 列のあとに、列を足した（option_notes・pins）。旧実装の列は、そのまま、行の先頭にある
    const legacyRows = fixture('answers.v1.csv').split('\r\n');
    const rows = toCSV(doc).split('\r\n');
    legacyRows.forEach((legacyRow, i) => {
      if (legacyRow) expect(rows[i]?.startsWith(`${legacyRow},`)).toBe(true);
    });
    expect(doc.progress).toEqual(legacy.progress);
  });

  test('.md も .json も読める。読んだ結果は、旧実装が書いた JSON と同じ', () => {
    const fromMd = parseAnswersFile(fixture('answers.v1.md'));
    const fromJson = parseAnswersFile(fixture('answers.v1.json'));
    expect(fromMd.ok && roundTrip(fromMd.value)).toEqual(json('answers.v1.json'));
    expect(fromJson.ok && roundTrip(fromJson.value)).toEqual(json('answers.v1.json'));
    expect(parseAnswersFile(`\ufeff${fixture('answers.v1.json')}`).ok, 'BOM つきも読める').toBe(true);
  });

  test('取り込み結果は、旧実装と同じ（compare の意見・ピン・その他・補足を含む）', () => {
    const parsed = parseAnswersFile(fixture('answers.v1.md'));
    if (!parsed.ok) throw new Error(parsed.errors.join());
    const r = importAnswers(survey, parsed.value, legacy.hash);
    expect(roundTrip(r.sheet.answers)).toEqual(legacy.imported.answers);
    expect(r.sheet.respondent).toBe(legacy.imported.respondent);
    expect(r.sheet.finished).toBe(legacy.imported.finished);
    expect([r.ignored, r.surveyMismatch, r.hashMismatch]).toEqual([[], false, false]);
  });

  test('一番小さな回答ファイル（hash なし・compare なし）も読める', () => {
    const tiny = surveyOf({
      id: 'tiny',
      title: '小さな定義',
      questions: [{ id: 'q1', type: 'single', title: 'どれ', options: ['a', 'b'] }],
    });
    const parsed = parseAnswersFile(fixture('answers.v1.minimal.json'));
    if (!parsed.ok) throw new Error(parsed.errors.join());
    const r = importAnswers(tiny, parsed.value, 'any-hash');
    expect(r.sheet.answers).toEqual({ q1: { value: 'o2' } });
    expect(r.hashMismatch).toBe(false);
    expect(r.sheet.finished).toBe(true);
  });
});

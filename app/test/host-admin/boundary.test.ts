// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { parseAggregate } from '../../src/host-admin/api/aggregate';
import { parseResponses } from '../../src/host-admin/api/responses';
import { parseSurveyList } from '../../src/host-admin/api/survey';
import { el } from '../../src/host-admin/element';
import { hrefOf, parseRoute } from '../../src/host-admin/route';
import { parseSurveyFile } from '../../src/host-admin/screens/publish';
import { aggregate, responses, survey } from './fixtures';

describe('応答の parse（境界）', () => {
  test('見本は、通る', () => {
    expect(parseSurveyList([survey()])).toHaveLength(1);
    expect(parseAggregate(aggregate)?.questions).toHaveLength(5);
    expect(parseResponses(responses)?.rows).toHaveLength(2);
    expect(parseResponses(responses)?.survey?.title).toBe('カフェの感想');
  });

  test('形の違うものは、一部だけ拾わず、全体を断る', () => {
    expect(parseSurveyList([survey(), { id: 'x' }])).toBeUndefined();
    expect(parseSurveyList([survey({ effectiveStatus: 'weird' })])).toBeUndefined();
    expect(
      parseAggregate({
        ...aggregate,
        questions: [{ ...aggregate.questions[0], options: [{ id: 'a', count: 'many' }] }],
      }),
    ).toBeUndefined();
    expect(
      parseAggregate({ ...aggregate, questions: [{ ...aggregate.questions[0], texts: [{ respondent: 1 }] }] }),
    ).toBeUndefined();
    expect(parseResponses({ responses: [{ rid: 'a', status: 'other' }] })).toBeUndefined();
    expect(parseResponses(null)).toBeUndefined();
    // 回答の中身（回答ファイルの形）でないものも、断る
    expect(parseResponses({ responses: [{ ...responses.responses[0], doc: { answers: [] } }] })).toBeUndefined();
  });

  test('定義が読めなくても、回答の一覧は読める（回答は、文字で出す）', () => {
    expect(parseResponses({ ...responses, survey: { id: 'cafe' } })?.survey).toBeUndefined();
    expect(parseResponses({ ...responses, survey: undefined })?.rows).toHaveLength(2);
  });
});

describe('ルート', () => {
  test('往復できる。壊れた %-エンコードは、見つからない', () => {
    for (const route of [
      { kind: 'list' },
      { kind: 'publish' },
      { kind: 'aggregate', id: 'a/b 日本語' },
      { kind: 'responses', id: 'x' },
      { kind: 'settings', id: 'x y' },
      { kind: 'response', id: 'x', rid: 'ab12' },
    ] as const) {
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
    expect(parseRoute('')).toEqual({ kind: 'list' });
    expect(parseRoute('#/s/%E0%A4%A')).toEqual({ kind: 'notFound' });
    expect(parseRoute('#/nope')).toEqual({ kind: 'notFound' });
    expect(parseRoute('#/s/x/aggregate/extra')).toEqual({ kind: 'notFound' });
  });
});

describe('定義のファイル', () => {
  test('id を取り出す。JSON でない・オブジェクトでない・id がないものは断る', () => {
    expect(parseSurveyFile('{"id":"a","title":"T"}')).toMatchObject({ ok: true, survey: { id: 'a', title: 'T' } });
    expect(parseSurveyFile('nope').ok).toBe(false);
    expect(parseSurveyFile('[1]').ok).toBe(false);
    expect(parseSurveyFile('{"id":1}').ok).toBe(false);
  });
});

describe('DOM の組み立て', () => {
  test('文字は、要素にならない', () => {
    const node = el('p', {}, '<img src=x onerror=alert(1)>');
    expect(node.querySelector('img')).toBeNull();
    expect(node.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  test('on*・style・srcdoc の属性は、付けられない', () => {
    expect(() => el('p', { onclick: 'alert(1)' })).toThrow();
    expect(() => el('p', { style: 'color:red' })).toThrow();
    expect(() => el('iframe', { srcdoc: '<p>' })).toThrow();
  });
});

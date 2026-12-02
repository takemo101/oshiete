// スキルの例（skills/oshiete/examples/*.survey.json）は、いつでも検査に通る。
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { formatIssue, hashSurvey, inspectSurvey } from '../../src/shared';

const dir = new URL('../../../skills/oshiete/examples/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.survey.json'));

describe('examples/*.survey.json', () => {
  test('例が見つかる', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  test.each(files)('%s は検査に通る', (file) => {
    const raw = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    const { result } = inspectSurvey(raw);
    expect(result.ok ? [] : result.errors.map(formatIssue)).toEqual([]);
    expect(hashSurvey(raw)).toMatch(/^[0-9a-f]{14}$/);
  });
});

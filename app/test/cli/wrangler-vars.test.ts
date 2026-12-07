// wrangler.jsonc の vars を、冪等に書く（コメント・利用者の項目を残す）。
import { describe, expect, it } from 'vitest';
import { stripJsonc } from '../../src/cli/commands/host/wrangler-config';
import { ensureVars, readVars } from '../../src/cli/commands/host/wrangler-vars';

const WANT = { OSHIETE_AUTH: 'access', OSHIETE_ACCESS_TEAM: 'myteam' } as const;

function applied(text: string, want: Readonly<Record<string, string>> = WANT) {
  const r = ensureVars(text, 'w.jsonc', want);
  if (!r.ok) throw new Error(r.errors.join());
  return r.value;
}
const varsIn = (text: string): unknown => (JSON.parse(stripJsonc(text)) as { vars?: unknown }).vars;

describe('ensureVars', () => {
  it('vars がなければ、先頭に足す（コメントは、そのまま）', () => {
    const text = '// メモ\n{\n  "name": "x", // 名前\n}\n';
    const r = applied(text);
    expect(r.changed).toEqual(['OSHIETE_AUTH', 'OSHIETE_ACCESS_TEAM']);
    expect(r.commentsLost).toBe(false);
    expect(r.text).toContain('// メモ');
    expect(r.text).toContain('// 名前');
    expect(varsIn(r.text)).toEqual(WANT);
  });

  it('同じ値なら、何も変えない。2 回目も、同じ', () => {
    const first = applied('{ "name": "x" }').text;
    const again = applied(first);
    expect(again.changed).toEqual([]);
    expect(again.text).toBe(first);
  });

  it('あるキーは、その場で差し替え、ないキーは、足す。利用者のキーとコメントは、残る', () => {
    const text = '{\n  "vars": {\n    // 利用者\n    "MINE": "1", /* 値 */\n    "OSHIETE_AUTH": "basic",\n  },\n}\n';
    const r = applied(text);
    expect(r.changed).toEqual(['OSHIETE_AUTH', 'OSHIETE_ACCESS_TEAM']);
    expect(r.text).toContain('// 利用者');
    expect(r.text).toContain('/* 値 */');
    expect(r.text.match(/OSHIETE_AUTH/g)).toHaveLength(1);
    expect(varsIn(r.text)).toEqual({ MINE: '1', ...WANT });
  });

  it('空の vars・文字列の中の "vars" や、別の場所の同名キーに、惑わされない', () => {
    expect(varsIn(applied('{ "vars": {} }').text)).toEqual(WANT);
    const decoy =
      '{ "name": "has \\"vars\\" {", "env": { "x": { "vars": { "OSHIETE_AUTH": "no" } } }, "vars": { "A": "b" } }';
    const r = applied(decoy);
    expect(varsIn(r.text)).toEqual({ A: 'b', ...WANT });
    expect(r.text).toContain('"vars": { "OSHIETE_AUTH": "no" }');
  });

  it('文字列でない値のキーも、差し替える。vars が、オブジェクトでなければ、断る', () => {
    expect(varsIn(applied('{ "vars": { "OSHIETE_AUTH": 1 } }').text)).toEqual(WANT);
    const bad = ensureVars('{ "vars": 3 }', 'w.jsonc', WANT);
    expect(bad.ok).toBe(false);
  });

  it('読めない JSON は、断る。readVars は、文字列の変数だけ返す', () => {
    expect(ensureVars('{ nope', 'w.jsonc', WANT).ok).toBe(false);
    const r = readVars('{ "vars": { "A": "x", "B": 2 } }', 'w.jsonc');
    expect(r.ok && r.value).toEqual({ A: 'x' });
  });
});

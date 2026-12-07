// `wrangler.jsonc` の `vars`（秘密でない変数：`OSHIETE_AUTH`・`OSHIETE_ACCESS_TEAM`・`OSHIETE_ACCESS_AUD`）を、冪等に書く。
// ふつうの場合は、文字列を差し替える・足すだけ（コメント・利用者の項目は、そのまま）。形が想定と違うときだけ、JSON を組み直す（コメントは、消える）。
import { fail, ok, type Result } from '../../../shared';
import { afterRootBrace, asRecord, stripJsonc } from './wrangler-config';

/** 空白とコメントを飛ばした、次の位置 */
function skipTrivia(text: string, from: number): number {
  let i = from;
  while (i < text.length) {
    const ch = text[i] ?? '';
    if (/\s/.test(ch)) i++;
    else if (ch === '/' && text[i + 1] === '/') while (i < text.length && text[i] !== '\n') i++;
    else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else break;
  }
  return i;
}

/** `i` が開きの `"` の文字列の、閉じの次の位置 */
function skipString(text: string, i: number): number {
  let j = i + 1;
  while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
  return j + 1;
}

/** 値（文字列・オブジェクト・配列・それ以外）の、次の位置 */
function skipValue(text: string, from: number): number {
  const first = text[from];
  if (first === '"') return skipString(text, from);
  if (first === '{' || first === '[') {
    let depth = 0;
    let i = from;
    while (i < text.length) {
      i = skipTrivia(text, i);
      const ch = text[i];
      if (ch === '"') {
        i = skipString(text, i);
        continue;
      }
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) return i + 1;
      }
      i++;
    }
    return text.length;
  }
  let i = from;
  while (i < text.length && !/[\s,}\]/]/.test(text[i] ?? '')) i++;
  return i;
}

interface Member {
  readonly key: string;
  readonly valueStart: number;
  readonly valueEnd: number;
}

/** `open` の `{` から始まるオブジェクトの、直下のメンバー（キーと、値の範囲）。読めなければ undefined */
function membersOf(text: string, open: number): readonly Member[] | undefined {
  const members: Member[] = [];
  let i = open + 1;
  while (i < text.length) {
    i = skipTrivia(text, i);
    const ch = text[i];
    if (ch === '}') return members;
    if (ch === ',') {
      i++;
      continue;
    }
    if (ch !== '"') return undefined;
    const keyEnd = skipString(text, i);
    const colon = skipTrivia(text, keyEnd);
    if (text[colon] !== ':') return undefined;
    const valueStart = skipTrivia(text, colon + 1);
    const valueEnd = skipValue(text, valueStart);
    const key: unknown = JSON.parse(text.slice(i, keyEnd));
    if (typeof key !== 'string') return undefined;
    members.push({ key, valueStart, valueEnd });
    i = valueEnd;
  }
  return undefined;
}

export interface VarsSetup {
  readonly text: string;
  /** 足した・変えた変数の名前（なければ、空：何も変えていない） */
  readonly changed: readonly string[];
  /** コメントを、失った（JSON を組み直したため） */
  readonly commentsLost: boolean;
}

const stringVars = (v: unknown): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(asRecord(v) ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string'));

function parseRoot(text: string, file: string): Result<Record<string, unknown>, string> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonc(text));
  } catch (e) {
    return fail(`${file} を読めません: ${e instanceof Error ? e.message : e}`);
  }
  const root = asRecord(raw);
  return root ? ok(root) : fail(`${file} が、オブジェクトではありません`);
}

/** いま `vars` にある、文字列の変数 */
export function readVars(text: string, file: string): Result<Readonly<Record<string, string>>, string> {
  const root = parseRoot(text, file);
  return root.ok ? ok(stringVars(root.value.vars)) : root;
}

const entryLine = (key: string, value: string, indent: string): string =>
  `${indent}${JSON.stringify(key)}: ${JSON.stringify(value)}`;

/** `wanted` の変数を、`vars` に書く（冪等：すでに同じ値なら、何も変えない） */
export function ensureVars(
  text: string,
  file: string,
  wanted: Readonly<Record<string, string>>,
): Result<VarsSetup, string> {
  const parsed = parseRoot(text, file);
  if (!parsed.ok) return parsed;
  const root = parsed.value;
  if (root.vars !== undefined && !asRecord(root.vars)) return fail(`${file} の vars が、オブジェクトではありません`);
  const current = stringVars(root.vars);
  const changed = Object.keys(wanted).filter((k) => current[k] !== wanted[k]);
  if (changed.length === 0) return ok({ text, changed, commentsLost: false });

  const head = afterRootBrace(text);
  if (root.vars === undefined && head >= 0) {
    const lines = changed.map((k) => entryLine(k, wanted[k] ?? '', '    ')).join(',\n');
    return ok({
      text: `${text.slice(0, head)}\n  "vars": {\n${lines}\n  },${text.slice(head)}`,
      changed,
      commentsLost: false,
    });
  }
  const rootMembers = head >= 0 ? membersOf(text, head - 1) : undefined;
  const varsAt = rootMembers?.findLast((m) => m.key === 'vars')?.valueStart;
  const varsMembers = varsAt !== undefined && text[varsAt] === '{' ? membersOf(text, varsAt) : undefined;
  if (varsAt !== undefined && varsMembers) {
    let next = text;
    const missing: string[] = [];
    const replaces: { start: number; end: number; value: string }[] = [];
    for (const key of changed) {
      const member = varsMembers.findLast((m) => m.key === key);
      const value = JSON.stringify(wanted[key]);
      if (member) replaces.push({ start: member.valueStart, end: member.valueEnd, value });
      else missing.push(key);
    }
    for (const r of replaces.sort((a, b) => b.start - a.start))
      next = `${next.slice(0, r.start)}${r.value}${next.slice(r.end)}`;
    if (missing.length > 0) {
      const lines = missing.map((k) => entryLine(k, wanted[k] ?? '', '    '));
      const insert =
        varsMembers.length === 0 ? `\n${lines.join(',\n')}\n  ` : `\n${lines.map((l) => `${l},`).join('\n')}`;
      next = `${next.slice(0, varsAt + 1)}${insert}${next.slice(varsAt + 1)}`;
    }
    return ok({ text: next, changed, commentsLost: false });
  }
  const rebuilt = { ...root, vars: { ...asRecord(root.vars), ...wanted } };
  return ok({
    text: `${JSON.stringify(rebuilt, null, 2)}\n`,
    changed,
    commentsLost: text.includes('//') || text.includes('/*'),
  });
}

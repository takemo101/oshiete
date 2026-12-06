// アーキテクチャのテスト（docs/design-principles.md の 8）。import を正規表現で集めるだけ（ツールを増やさない）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
const EXTENSIONS = ['.ts', '.tsx'];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const sources = walk(SRC).filter((f) => EXTENSIONS.some((ext) => f.endsWith(ext)));

/** コメントの中の `import` を拾わない */
const withoutComments = (code: string): string =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');

const IMPORT =
  /(?:\bimport|\bexport)\s+(?:type\s+)?(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

/** ファイルが import している指定子（`./x`・`react`・`node:fs` …） */
function specifiersOf(file: string): string[] {
  const code = withoutComments(readFileSync(file, 'utf8'));
  return [...code.matchAll(IMPORT)].map((m) => m[1] ?? m[2] ?? '');
}

function resolveRelative(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  const candidates = [
    base,
    ...EXTENSIONS.map((ext) => base + ext),
    ...EXTENSIONS.map((ext) => join(base, `index${ext}`)),
  ];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile());
}

const rel = (file: string): string => relative(SRC, file).split(sep).join('/');
const isRelative = (s: string): boolean => s.startsWith('.');
const NODE_BUILTINS = new Set(builtinModules.map((m) => m.replace(/^node:/, '')));
const isNodeModule = (s: string): boolean => s.startsWith('node:') || NODE_BUILTINS.has(s.split('/')[0] ?? '');
const isReact = (s: string): boolean =>
  s === 'react' || s.startsWith('react/') || s === 'react-dom' || s.startsWith('react-dom/');

describe('アーキテクチャ', () => {
  test('ソースが見つかる', () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  test('src/shared/ は、web/・server/・cli/・node:*・react を import しない（依存は shared へ向かう）', () => {
    const violations: string[] = [];
    for (const file of sources.filter((f) => rel(f).startsWith('shared/'))) {
      for (const spec of specifiersOf(file)) {
        if (isNodeModule(spec) || isReact(spec)) {
          violations.push(`${rel(file)} → ${spec}`);
          continue;
        }
        if (!isRelative(spec)) continue;
        const target = rel(resolve(dirname(file), spec));
        const outside =
          target.startsWith('..') ||
          ['web', 'server', 'cli', 'host', 'host-admin'].includes(target.split('/')[0] ?? '');
        if (outside) violations.push(`${rel(file)} → ${spec}`);
      }
    }
    expect(violations).toEqual([]);
  });

  test('src/host/（Workers でも動くアプリ）は、node:*・server/・cli/・web/ を import しない。shared にだけ依存する', () => {
    const violations: string[] = [];
    for (const file of sources.filter((f) => rel(f).startsWith('host/'))) {
      for (const spec of specifiersOf(file)) {
        if (isNodeModule(spec) || isReact(spec)) {
          violations.push(`${rel(file)} → ${spec}`);
          continue;
        }
        if (!isRelative(spec)) continue;
        const target = rel(resolve(dirname(file), spec));
        if (['web', 'server', 'cli', 'host-admin'].includes(target.split('/')[0] ?? ''))
          violations.push(`${rel(file)} → ${spec}`);
      }
    }
    expect(violations).toEqual([]);
  });

  test('src/server/ は、cli/ を import しない（cli → server は、組み立てのための依存。逆は、ない）', () => {
    const violations: string[] = [];
    for (const file of sources.filter((f) => rel(f).startsWith('server/'))) {
      for (const spec of specifiersOf(file)) {
        if (!isRelative(spec)) continue;
        if (rel(resolve(dirname(file), spec)).split('/')[0] === 'cli') violations.push(`${rel(file)} → ${spec}`);
      }
    }
    expect(violations).toEqual([]);
  });

  test('src/ に、循環 import がない', () => {
    const graph = new Map<string, string[]>();
    for (const file of sources) {
      const deps = specifiersOf(file)
        .filter(isRelative)
        .map((s) => resolveRelative(file, s))
        .filter((d): d is string => d !== undefined);
      graph.set(file, deps);
    }
    const cycles: string[] = [];
    const state = new Map<string, 'visiting' | 'done'>();
    const stack: string[] = [];
    const visit = (file: string): void => {
      if (state.get(file) === 'done') return;
      if (state.get(file) === 'visiting') {
        cycles.push([...stack.slice(stack.indexOf(file)), file].map(rel).join(' → '));
        return;
      }
      state.set(file, 'visiting');
      stack.push(file);
      for (const dep of graph.get(file) ?? []) visit(dep);
      stack.pop();
      state.set(file, 'done');
    };
    for (const file of graph.keys()) visit(file);
    expect(cycles).toEqual([]);
  });

  test('utils・helpers・common という名前のディレクトリがない（ドメインの語彙で名づける）', () => {
    const banned = new Set(['utils', 'helpers', 'common']);
    const dirs = new Set(sources.flatMap((f) => rel(f).split('/').slice(0, -1)));
    expect([...dirs].filter((d) => banned.has(d))).toEqual([]);
  });
});

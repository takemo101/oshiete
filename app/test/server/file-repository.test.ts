// FileSessionRepository：契約テスト（インメモリ版と同じもの）＋ファイル構成・原子的な書き込み・ロック。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileSessionLock, FileSessionRepository } from '../../src/server/file-repository';
import { parseStateBody, Session } from '../../src/shared';
import { compareSurvey, demoSurvey, someAnswers, stateBody } from '../support/demo-survey';
import { sessionId } from '../support/fakes';
import { sessionRepositoryContract } from '../support/repository-contract';
import { rmTmp, tmpDir } from '../support/tmp';

sessionRepositoryContract('FileSessionRepository', () => {
  const root = tmpDir();
  return {
    repo: new FileSessionRepository(root),
    lock: new FileSessionLock(root),
    reopen: () => new FileSessionRepository(root),
    cleanup: () => rmTmp(root),
  };
});

const T = (n: number): string => new Date(Date.parse('2025-01-01T00:00:00.000Z') + n * 1000).toISOString();
const dirs: string[] = [];
const newRoot = (): string => {
  const d = tmpDir();
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmTmp(d);
});

const open = (raw = demoSurvey()): Session => {
  const r = Session.open({ raw, baseDir: '/work', now: T(0) });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
};

const submit = (s: Session, answers: Record<string, unknown>, n: number): Session => {
  const sheet = parseStateBody(s.survey, stateBody(answers), T(n));
  if (!sheet.ok) throw new Error('sheet');
  const r = s.submit(sheet.value, T(n));
  if (!r.ok) throw new Error('submit');
  return r.value.session;
};

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const json = (file: string): Record<string, unknown> => JSON.parse(read(file));

describe('保存先のファイル構成（docs/design.md）', () => {
  it('survey.json・state.json・meta.json・rounds/NNN.{md,json}・answers.md と、.oshiete/.gitignore を作る', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    let s = open();
    repo.store(s);
    const dir = path.join(root, '.oshiete', 'demo-survey');
    expect(read(path.join(root, '.oshiete', '.gitignore'))).toBe('*\n');
    expect(fs.readdirSync(dir).sort()).toEqual(['meta.json', 'rounds', 'state.json', 'survey.json']);
    expect(json(path.join(dir, 'survey.json')).purpose).toBe('SECRET-PURPOSE');

    s = submit(s, someAnswers(), 1);
    repo.store(s);
    expect(fs.readdirSync(path.join(dir, 'rounds')).sort()).toEqual(['001.json', '001.md']);
    const body = json(path.join(dir, 'rounds', '001.json'));
    expect(Object.keys(body).sort()).toEqual(['changedIds', 'doc', 'newIds', 'round']);
    expect(body.round).toBe(1);
    expect(read(path.join(dir, 'answers.md'))).toBe(read(path.join(dir, 'rounds', '001.md')));
    expect(read(path.join(dir, 'answers.md'))).toContain('```json oshiete-answers');
    const meta = json(path.join(dir, 'meta.json'));
    expect(meta).toMatchObject({
      closed: false,
      closeMessage: '',
      baseDir: '/work',
      rounds: [{ n: 1, kind: 'submit', appliedAt: null }],
    });
    expect(fs.readdirSync(dir).every((f) => !f.endsWith('.tmp'))).toBe(true);
  });

  it('変わったファイルだけを書く（自動保存で、定義・往復を書き直さない。処理済みにしても、回答ファイルは変わらない）', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    const dir = path.join(root, '.oshiete', 'demo-survey');
    repo.store(submit(open(), someAnswers(), 1));
    const s = repo.findById(sessionId('demo-survey'));
    if (!s) throw new Error('ない');
    const stat = (f: string) => fs.statSync(path.join(dir, f)).mtimeMs;
    const files = {
      survey: 'survey.json',
      meta: 'meta.json',
      round: 'rounds/001.json',
      answers: 'answers.md',
      state: 'state.json',
    };
    // 書き直されたかが分かるように、更新時刻を未来にずらしておく
    const later = new Date(Date.now() + 5000);
    for (const f of Object.values(files)) fs.utimesSync(path.join(dir, f), later, later);
    const marked = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, stat(f)]));

    // 自動保存：state.json だけ
    const sheet = parseStateBody(s.survey, stateBody(someAnswers({ tool: { value: 'paper' } })), T(5));
    if (!sheet.ok) throw new Error('sheet');
    repo.store(s.withSheet(sheet.value));
    expect(stat('state.json')).not.toBe(marked.state);
    expect(stat('survey.json')).toBe(marked.survey);
    expect(stat('meta.json')).toBe(marked.meta);
    expect(stat('rounds/001.json')).toBe(marked.round);

    // 処理済みにする：survey.json・meta.json（回答ファイルは、そのまま）
    const loaded = repo.findById(sessionId('demo-survey'));
    const applied = loaded?.apply(
      { round: 1, append: [{ questions: [{ id: 'why', type: 'text', title: '理由は？' }] }] },
      T(6),
    );
    if (!applied?.ok) throw new Error('apply');
    repo.store(applied.value.session);
    expect(stat('survey.json')).not.toBe(marked.survey);
    expect(stat('meta.json')).not.toBe(marked.meta);
    expect(stat('rounds/001.json')).toBe(marked.round);
    expect(stat('answers.md')).toBe(marked.answers);
  });

  it('2 回目の送信は rounds/002.*・answers.md を更新する。作り直すと、古い往復・answers.md も消える', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    const dir = path.join(root, '.oshiete', 'demo-survey');
    let s = submit(open(), someAnswers(), 1);
    const applied = s.apply(
      { round: 1, append: [{ questions: [{ id: 'why', type: 'text', title: '理由は？' }] }] },
      T(2),
    );
    if (!applied.ok) throw new Error('apply');
    s = submit(applied.value.session, someAnswers({ why: { value: '手作業' } }), 3);
    repo.store(s);
    expect(fs.readdirSync(path.join(dir, 'rounds')).sort()).toEqual(['001.json', '001.md', '002.json', '002.md']);
    expect(read(path.join(dir, 'answers.md'))).toContain('手作業');

    // 別のプロセス（findById していないインスタンス）からの作り直し
    new FileSessionRepository(root).store(open());
    expect(fs.readdirSync(path.join(dir, 'rounds'))).toEqual([]);
    expect(fs.existsSync(path.join(dir, 'answers.md'))).toBe(false);
  });

  it('source.json：埋め込み前の定義が、別にあるときだけ作る。旧い保存先（source.json なし）は、survey.json が、そのまま埋め込み前の定義', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    const dir = path.join(root, '.oshiete', 'demo-survey');
    repo.store(open());
    expect(fs.existsSync(path.join(dir, 'source.json'))).toBe(false);

    const embedded = Session.open({
      raw: demoSurvey({ description: '![図](data:image/png;base64,AAAA)' }),
      source: demoSurvey({ description: '![図](img/a.png)' }),
      baseDir: '/work',
      now: T(0),
    });
    if (!embedded.ok) throw new Error('open');
    repo.store(embedded.value);
    expect(json(path.join(dir, 'source.json')).description).toBe('![図](img/a.png)');
    expect(json(path.join(dir, 'survey.json')).description).toContain('base64');
    expect(new FileSessionRepository(root).findById(sessionId('demo-survey'))?.hash).toBe(embedded.value.hash);

    // 自動保存では、source.json を書き直さない
    const stamp = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(dir, 'source.json'), stamp, stamp);
    const before = fs.statSync(path.join(dir, 'source.json')).mtimeMs;
    const s = repo.findById(sessionId('demo-survey'));
    if (!s) throw new Error('ない');
    repo.store(s.withSheet({ ...s.sheet, respondent: '田中' }));
    expect(fs.statSync(path.join(dir, 'source.json')).mtimeMs).toBe(before);

    // 旧い保存先：source.json がなければ、survey.json が、埋め込み前の定義
    fs.rmSync(path.join(dir, 'source.json'));
    const legacy = new FileSessionRepository(root).findById(sessionId('demo-survey'));
    expect(legacy?.source).toEqual(legacy?.raw);
  });

  it('list：survey.json のあるセッションだけ、名前の順', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    expect(repo.list()).toEqual([]);
    repo.store(open(demoSurvey({ id: 'zeta' })));
    repo.store(open(demoSurvey({ id: 'alpha' })));
    fs.mkdirSync(path.join(root, '.oshiete', 'empty-dir'));
    fs.mkdirSync(path.join(root, '.oshiete', 'Bad_Name'));
    expect(repo.list()).toEqual(['alpha', 'zeta']);
  });
});

describe('読み込み（保存先は、未信頼の入力）', () => {
  it('旧い meta.json（kind なし・meta なし）も読める', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    const s = submit(open(), someAnswers(), 1);
    repo.store(s);
    const dir = path.join(root, '.oshiete', 'demo-survey');
    const meta = json(path.join(dir, 'meta.json'));
    const rounds = (meta.rounds as Record<string, unknown>[]).map(({ kind: _kind, ...r }) => r);
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ ...meta, rounds, notice: undefined }));
    expect(new FileSessionRepository(root).findById(s.id)?.rounds.find(1)?.kind).toBe('submit');
    fs.rmSync(path.join(dir, 'meta.json'));
    const bare = new FileSessionRepository(root).findById(s.id);
    expect(bare?.rounds.length).toBe(0);
    expect(bare?.closed).toBeNull();
    expect(Date.parse(bare?.createdAt ?? '')).not.toBeNaN();
  });

  it('壊れたファイルは、ファイル名つきで投げる（Fault）', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    repo.store(open());
    const dir = path.join(root, '.oshiete', 'demo-survey');
    fs.writeFileSync(path.join(dir, 'meta.json'), '{ broken');
    expect(() => new FileSessionRepository(root).findById(sessionId('demo-survey'))).toThrow(
      /meta\.json は、JSON として読めません/,
    );
    fs.writeFileSync(path.join(dir, 'meta.json'), '{}');
    fs.writeFileSync(path.join(dir, 'survey.json'), JSON.stringify({ id: 'demo-survey', title: 't' }));
    expect(() => new FileSessionRepository(root).findById(sessionId('demo-survey'))).toThrow(/定義にエラーがあります/);
  });

  it('meta.json にある往復の記録ファイルが無ければ、投げる', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    repo.store(submit(open(), someAnswers(), 1));
    fs.rmSync(path.join(root, '.oshiete', 'demo-survey', 'rounds', '001.json'));
    expect(() => new FileSessionRepository(root).findById(sessionId('demo-survey'))).toThrow(/001\.json がありません/);
  });

  it('state.json が壊れた形でも、空の回答として読む（定義にない質問は捨てる）', () => {
    const root = newRoot();
    const repo = new FileSessionRepository(root);
    repo.store(open());
    const file = path.join(root, '.oshiete', 'demo-survey', 'state.json');
    fs.writeFileSync(
      file,
      JSON.stringify({ answers: { tool: { value: 'excel' }, ghost: { value: 1 } }, respondent: 'x', updatedAt: T(1) }),
    );
    const s = new FileSessionRepository(root).findById(sessionId('demo-survey'));
    expect(s?.sheet.answers).toEqual({ tool: { value: 'excel' } });
    expect(s?.sheet.updatedAt).toBe(T(1));
    fs.writeFileSync(file, '[]');
    expect(new FileSessionRepository(root).findById(sessionId('demo-survey'))?.sheet.answers).toEqual({});
  });
});

describe('FileSessionLock', () => {
  it('別のインスタンス（別のプロセスに当たる）とも、重ならない', async () => {
    const root = newRoot();
    const id = sessionId('lock-test');
    const a = new FileSessionLock(root);
    const b = new FileSessionLock(root);
    const order: string[] = [];
    const held = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const first = a.exclusive(id, async () => {
      order.push('a-start');
      held.resolve();
      await gate.promise;
      order.push('a-end');
    });
    await held.promise; // a がロックを持っているときに、b が取りに行く
    const second = b.exclusive(id, () => {
      order.push('b');
    });
    gate.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(['a-start', 'a-end', 'b']);
    expect(fs.existsSync(a.lockPath(id))).toBe(false);
  });

  it('古いロック（外れなかったもの）は取り除き、新しいロックのままなら、待ってから諦める', async () => {
    const root = newRoot();
    const id = sessionId('stale-lock');
    const lock = new FileSessionLock(root, { staleMs: 50, timeoutMs: 300 });
    fs.mkdirSync(lock.lockPath(id), { recursive: true });
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lock.lockPath(id), old, old);
    expect(await lock.exclusive(id, () => 'ok')).toBe('ok');

    // 実際の待ち時間（timeoutMs）の挙動を確かめるので、時計は進めない
    const patient = new FileSessionLock(root, { staleMs: 60_000, timeoutMs: 150 });
    fs.mkdirSync(patient.lockPath(id), { recursive: true });
    await expect(patient.exclusive(id, () => 'never')).rejects.toThrow(/ロックが外れません/);
    expect(fs.existsSync(patient.lockPath(id))).toBe(true); // 他者のロックは、外さない
  });
});

it('compare の定義でも、保存先の構成は同じ', () => {
  const root = newRoot();
  new FileSessionRepository(root).store(open(compareSurvey()));
  expect(fs.existsSync(path.join(root, '.oshiete', 'design-deck', 'survey.json'))).toBe(true);
});

// SessionRepository のファイル版：`<root>/.oshiete/<session>/` に、集約を保存する（docs/design.md の「AI モード」）。
//
//   survey.json        現在の定義（intent を含む。AI が足した節は section.round が付く。ローカルの画像は、data URI に埋め込み済み）
//   source.json        埋め込み前の定義（画像は相対パスのまま）。ハッシュは、これから求める。ない（旧い保存先）ときは、survey.json がそれ
//   state.json         画面の回答の状態
//   meta.json          { createdAt, closed, closeMessage, closedBy, closedAt, notice, baseDir, rounds:[{n, kind, submittedAt, appliedAt, …}] }
//   rounds/001.md      「AI に送る」ごとの回答ファイル（toAnswersFile）
//   rounds/001.json    { round, doc, newIds[], changedIds[] }
//   answers.md         最新の回答ファイル
//
// どのファイルも、一時ファイル → rename で書く（書き込み途中で壊れない）。meta.json を最後に書く（往復は、ファイルが揃ってから現れる）。
// 集約は、不変の値：変わっていないものは、前に読んだ・書いたものと「同じ参照」なので、変わった所のファイルだけを書く（画像入りの定義を、自動保存のたびに書かない）。
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import {
  type AnswersDoc,
  asSurveyJson,
  type Closed,
  describeError,
  emptySheet,
  formatIssue,
  KeyedMutex,
  type MoreRound,
  parseAnswersDoc,
  parseStateBody,
  parseSurvey,
  parseSurveyId,
  questionIndex,
  type Round,
  Rounds,
  Session,
  type SessionId,
  type SessionLock,
  type SessionRepository,
  type Survey,
  toAnswersFile,
} from '../shared';
import {
  answersFile,
  ensureBase,
  errnoOf,
  fileStamp,
  oshieteDir,
  readJsonFile,
  roundFile,
  sessionDir,
  writeFileAtomic,
  writeJsonAtomic,
} from './files';

/* ---------- ファイルの形（境界：読むときに parse する） ---------- */

const RoundMeta = z.object({
  n: z.number().int().min(1),
  // 旧い meta.json には kind がない（「AI に送る」だけだった）
  kind: z.enum(['submit', 'more']).default('submit'),
  submittedAt: z.string(),
  appliedAt: z.string().nullable().default(null),
  question: z.string().optional(),
  count: z.number().int().optional(),
  prompt: z.string().optional(),
});

const MessageMeta = z.object({ id: z.number().int(), round: z.number().int(), at: z.string(), body: z.string() });

const Meta = z.object({
  createdAt: z.string().optional(),
  closed: z.boolean().default(false),
  closeMessage: z.string().default(''),
  closedBy: z.enum(['ai', 'customer']).optional(),
  closedAt: z.string().optional(),
  notice: z.string().nullish(),
  baseDir: z.string().nullish(),
  // 旧い meta.json には messages がない（AI からのメッセージは、なかった）
  messages: z.array(MessageMeta).default([]),
  rounds: z.array(RoundMeta).default([]),
});

const RoundBody = z.object({
  round: z.number().int().optional(),
  doc: z.unknown(),
  newIds: z.array(z.string()).default([]),
  changedIds: z.array(z.string()).default([]),
});

// state.json は、回答の形（parseStateBody）のほかに、最後に保存した時刻 updatedAt を持つ
type RoundBodyFile = z.input<typeof RoundBody>;

const StateStamp = z.object({ updatedAt: z.string().nullable().catch(null) });

const isoOf = (ms: number): string => new Date(ms).toISOString();

/** 読んだ meta.json（createdAt は、なければ定義ファイルの更新時刻） */
type ReadMeta = Omit<z.output<typeof Meta>, 'createdAt'> & { readonly createdAt: string };

interface CachedDefinition {
  readonly sig: string;
  /** survey.json の更新時刻（meta.json のない旧い保存先の、createdAt） */
  readonly mtimeMs: number;
  readonly raw: Session['raw'];
  readonly survey: Survey;
}

interface CachedRound {
  readonly sig: string;
  readonly doc: AnswersDoc;
  readonly newIds: readonly string[];
  readonly changedIds: readonly string[];
}

/** セッションの保存先 */
export interface SessionFiles {
  readonly dir: string;
  /** 「AI に送る」の n 回目の回答ファイル（`rounds/NNN.md`） */
  readonly roundMd: (n: number) => string;
  /** 最新の回答ファイル（`answers.md`） */
  readonly answersMd: string;
}

export class FileSessionRepository implements SessionRepository {
  /** 最後に読んだ・書いた集約（どのファイルを書き直すかの基準） */
  private readonly known = new Map<SessionId, Session>();
  private readonly definitions = new Map<string, CachedDefinition>();
  private readonly sources = new Map<string, { sig: string; source: Session['source'] }>();
  private readonly roundBodies = new Map<string, CachedRound>();

  constructor(readonly root: string) {}

  /** セッションの保存先（絶対パス）。保存先の配置を知るのは、ここだけ */
  filesOf(id: SessionId): SessionFiles {
    const dir = path.resolve(sessionDir(this.root, id));
    return {
      dir,
      roundMd: (n) => path.resolve(roundFile(dir, n, '.md')),
      answersMd: path.resolve(answersFile(dir)),
    };
  }

  /** survey.json のある、セッション名（昇順） */
  list(): SessionId[] {
    let names: string[];
    try {
      names = fs.readdirSync(oshieteDir(this.root));
    } catch (e) {
      if (errnoOf(e) === 'ENOENT') return [];
      throw e;
    }
    const ids: SessionId[] = [];
    for (const name of names.sort()) {
      const id = parseSurveyId(name);
      if (id.ok && fs.existsSync(path.join(sessionDir(this.root, name), 'survey.json'))) ids.push(id.value);
    }
    return ids;
  }

  findById(id: SessionId): Session | undefined {
    const dir = sessionDir(this.root, id);
    const definition = this.readDefinition(path.join(dir, 'survey.json'));
    if (definition === undefined) return undefined;
    const meta = this.readMeta(dir, definition.mtimeMs);
    const sheet = this.readSheet(dir, definition.survey);
    const rounds = this.readRounds(dir, meta.rounds, definition.survey);
    const closed: Closed | null = meta.closed
      ? { by: meta.closedBy ?? 'ai', at: meta.closedAt ?? '', message: meta.closeMessage }
      : null;
    const session = Session.restore({
      raw: definition.raw,
      source: this.readSource(path.join(dir, 'source.json'), definition.raw),
      survey: definition.survey,
      sheet,
      rounds,
      closed,
      notice: meta.notice ?? null,
      messages: meta.messages,
      createdAt: meta.createdAt,
      baseDir: meta.baseDir ?? null,
    });
    this.known.set(id, session);
    return session;
  }

  store(session: Session): void {
    const dir = sessionDir(this.root, session.id);
    const prev = this.known.get(session.id);
    ensureBase(this.root);
    fs.mkdirSync(path.join(dir, 'rounds'), { recursive: true });

    // 往復：新しい往復・回答が変わった往復だけ（処理済みにしただけなら、回答ファイルは書き直さない）
    let latest: { readonly n: number; readonly md: string } | undefined;
    for (const r of session.rounds.all) {
      if (prev?.rounds.find(r.n)?.doc === r.doc) continue;
      const body: RoundBodyFile = { round: r.n, doc: r.doc, newIds: [...r.newIds], changedIds: [...r.changedIds] };
      writeJsonAtomic(roundFile(dir, r.n, '.json'), body);
      const md = toAnswersFile(session.survey, r.doc);
      writeFileAtomic(roundFile(dir, r.n, '.md'), md);
      if (latest === undefined || r.n > latest.n) latest = { n: r.n, md };
    }
    if (latest) writeFileAtomic(answersFile(dir), latest.md);
    this.removeStaleRounds(dir, session.rounds.length, prev);

    if (prev?.raw !== session.raw) writeJsonAtomic(path.join(dir, 'survey.json'), session.raw);
    this.storeSource(dir, session, prev);
    if (prev?.sheet !== session.sheet) writeJsonAtomic(path.join(dir, 'state.json'), session.sheet);
    if (
      prev === undefined ||
      prev.rounds !== session.rounds ||
      prev.closed !== session.closed ||
      prev.notice !== session.notice ||
      prev.messages !== session.messages
    ) {
      writeJsonAtomic(path.join(dir, 'meta.json'), metaOf(session));
    }
    this.known.set(session.id, session);
  }

  /* ---------- 読む ---------- */

  /** 埋め込み前の定義（source.json）。ない（旧い保存先）ときは、survey.json の定義が、そのまま埋め込み前の定義 */
  private readSource(file: string, raw: Session['raw']): Session['source'] {
    const sig = fileStamp(file)?.key;
    if (sig === undefined) return raw;
    const cached = this.sources.get(file);
    if (cached?.sig === sig) return cached.source;
    const source = asSurveyJson(readJsonFile(file));
    if (source === undefined) throw new Error(`${file} は、定義（JSON のオブジェクト）ではありません`);
    this.sources.set(file, { sig, source });
    return source;
  }

  /** 埋め込み前の定義が、埋め込み後の定義と別にあるときだけ、source.json に書く（なければ、前のセッションの source.json を消す） */
  private storeSource(dir: string, session: Session, prev: Session | undefined): void {
    const file = path.join(dir, 'source.json');
    if (session.source === session.raw) {
      if (prev === undefined || prev.source !== prev.raw) fs.rmSync(file, { force: true });
    } else if (prev?.source !== session.source) {
      writeJsonAtomic(file, session.source);
    }
  }

  private readDefinition(file: string): CachedDefinition | undefined {
    const stamp = fileStamp(file);
    if (stamp === undefined) return undefined;
    const sig = stamp.key;
    const cached = this.definitions.get(file);
    if (cached?.sig === sig) return cached;
    const json = readJsonFile(file);
    const raw = asSurveyJson(json);
    if (raw === undefined) throw new Error(`${file} は、定義（JSON のオブジェクト）ではありません`);
    const parsed = parseSurvey(raw);
    if (!parsed.ok) {
      throw new Error(
        `${file} の定義にエラーがあります:\n${parsed.errors.map((e) => `  ${formatIssue(e)}`).join('\n')}`,
      );
    }
    const def: CachedDefinition = { sig, mtimeMs: stamp.mtimeMs, raw, survey: parsed.value.survey };
    this.definitions.set(file, def);
    return def;
  }

  private readMeta(dir: string, definitionMtimeMs: number): ReadMeta {
    const file = path.join(dir, 'meta.json');
    const raw = readJsonFile(file);
    const parsed = Meta.safeParse(raw === undefined ? {} : raw);
    if (!parsed.success) throw new Error(`${file} の形が正しくありません: ${parsed.error.message}`);
    return { ...parsed.data, createdAt: parsed.data.createdAt ?? isoOf(definitionMtimeMs) };
  }

  private readSheet(dir: string, survey: Survey): Session['sheet'] {
    const raw = readJsonFile(path.join(dir, 'state.json'));
    const stamp = StateStamp.safeParse(raw);
    if (!stamp.success) return emptySheet();
    const stored = stamp.data.updatedAt;
    const parsed = parseStateBody(survey, raw, stored ?? '');
    return parsed.ok ? { ...parsed.value, updatedAt: stored } : emptySheet();
  }

  private readRounds(dir: string, metas: ReadMeta['rounds'], survey: Survey): Rounds {
    const items: Round[] = metas.map((m) => {
      const { doc, newIds, changedIds } = this.readRoundBody(roundFile(dir, m.n, '.json'));
      const base = { n: m.n, submittedAt: m.submittedAt, appliedAt: m.appliedAt, doc, newIds, changedIds };
      if (m.kind === 'submit') return { kind: 'submit', ...base };
      const question = m.question === undefined ? undefined : questionIndex(survey).get(m.question);
      if (question === undefined || m.count === undefined) {
        throw new Error(`${path.join(dir, 'meta.json')}: round ${m.n}（別の案を見たい）の質問・数が、定義と合いません`);
      }
      const more: MoreRound = { kind: 'more', ...base, question: question.id, count: m.count, prompt: m.prompt ?? '' };
      return more;
    });
    const restored = Rounds.restore(items);
    if (!restored.ok)
      throw new Error(`${path.join(dir, 'meta.json')}: ${restored.errors.flatMap(describeError).join(' ')}`);
    return restored.value;
  }

  private readRoundBody(file: string): Pick<CachedRound, 'doc' | 'newIds' | 'changedIds'> {
    const sig = fileStamp(file)?.key;
    if (sig === undefined) throw new Error(`${file} がありません（meta.json の往復の記録と、合いません）`);
    const cached = this.roundBodies.get(file);
    if (cached?.sig === sig) return cached;
    const raw = readJsonFile(file);
    const body = RoundBody.safeParse(raw);
    if (!body.success) throw new Error(`${file} の形が正しくありません: ${body.error.message}`);
    const doc = parseAnswersDoc(body.data.doc);
    if (!doc.ok) throw new Error(`${file} の回答が読めません: ${doc.errors.join('、')}`);
    const entry: CachedRound = { sig, doc: doc.value, newIds: body.data.newIds, changedIds: body.data.changedIds };
    this.roundBodies.set(file, entry);
    return entry;
  }

  /** 往復が減った（`open --reset`）とき、残っている古い往復のファイル・最新の回答ファイルを消す */
  private removeStaleRounds(dir: string, count: number, prev: Session | undefined): void {
    if (prev !== undefined && prev.rounds.length <= count && count > 0) return;
    let found = prev?.rounds.length ?? 0;
    if (prev === undefined) {
      try {
        for (const name of fs.readdirSync(path.join(dir, 'rounds'))) {
          const m = /^(\d+)\.(?:md|json)$/.exec(name);
          if (m?.[1]) found = Math.max(found, Number(m[1]));
        }
      } catch (e) {
        if (errnoOf(e) !== 'ENOENT') throw e;
      }
    }
    for (let n = count + 1; n <= found; n++) {
      fs.rmSync(roundFile(dir, n, '.json'), { force: true });
      fs.rmSync(roundFile(dir, n, '.md'), { force: true });
    }
    if (count === 0) fs.rmSync(answersFile(dir), { force: true });
  }
}

function metaOf(s: Session): z.input<typeof Meta> {
  return {
    createdAt: s.createdAt,
    closed: s.closed !== null,
    closeMessage: s.closed?.message ?? '',
    ...(s.closed ? { closedBy: s.closed.by, closedAt: s.closed.at } : {}),
    notice: s.notice,
    messages: [...s.messages],
    baseDir: s.baseDir,
    rounds: s.rounds.all.map((r) => ({
      n: r.n,
      kind: r.kind,
      submittedAt: r.submittedAt,
      appliedAt: r.appliedAt,
      ...(r.kind === 'more' ? { question: r.question, count: r.count, prompt: r.prompt } : {}),
    })),
  };
}

/* ---------- ロック ---------- */

export interface FileLockOptions {
  /** この時間より古いロックは、取り除く（ミリ秒。既定 10 秒） */
  readonly staleMs?: number;
  /** ロックを取れずに待つ最長（ミリ秒。既定 15 秒） */
  readonly timeoutMs?: number;
}

/**
 * 同じセッションの「読む → 変える → 書く」を、1 つずつにする。プロセスの中は `KeyedMutex`、プロセスの間（サーバーと CLI の apply）は、
 * ロックのディレクトリ（`.oshiete/.locks/<session>`。`mkdir` は、原子的）。古いロックは、取り除く。
 */
export class FileSessionLock implements SessionLock {
  private readonly mutex = new KeyedMutex();
  private readonly staleMs: number;
  private readonly timeoutMs: number;

  constructor(
    private readonly root: string,
    opts: FileLockOptions = {},
  ) {
    this.staleMs = opts.staleMs ?? 10_000;
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  lockPath(id: SessionId): string {
    return path.join(oshieteDir(this.root), '.locks', id);
  }

  exclusive<T>(id: SessionId, fn: () => Promise<T> | T): Promise<T> {
    return this.mutex.run(id, async () => {
      const lock = this.lockPath(id);
      await this.acquire(lock);
      try {
        return await fn();
      } finally {
        fs.rmSync(lock, { recursive: true, force: true });
      }
    });
  }

  private async acquire(lock: string): Promise<void> {
    ensureBase(this.root);
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    const t0 = Date.now();
    for (;;) {
      try {
        fs.mkdirSync(lock);
        return;
      } catch (e) {
        if (errnoOf(e) !== 'EEXIST') throw e;
      }
      if (this.isStale(lock)) {
        fs.rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() - t0 > this.timeoutMs) throw new Error(`セッションを使えません（${lock} のロックが外れません）`);
      await sleep(20);
    }
  }

  private isStale(lock: string): boolean {
    try {
      return Date.now() - fs.statSync(lock).mtimeMs > this.staleMs;
    } catch (e) {
      if (errnoOf(e) === 'ENOENT') return false; // 別のプロセスが、いま外した
      throw e;
    }
  }
}

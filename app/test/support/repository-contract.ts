// SessionRepository・SessionLock の契約テスト。インメモリ版とファイル版の両方に、同じものを流す（docs/design-principles.md の 9）。
import { describe, expect, it } from 'vitest';
import { parseStateBody, Session, type SessionLock, type SessionRepository } from '../../src/shared';
import { compareSurvey, demoSurvey, designOption, someAnswers, stateBody } from './demo-survey';
import { sessionId } from './fakes';

export interface RepositoryHarness {
  readonly repo: SessionRepository;
  readonly lock: SessionLock;
  /** 同じ保存先を、別のインスタンス（別のプロセスの CLI に当たる）で開く。インメモリなら、同じもの */
  reopen(): SessionRepository;
  cleanup(): void;
}

/** 比較用：JSON にして戻した、集約の中身（undefined の項目・キーの順は、関係ない） */
export const snapshot = (s: Session | undefined): unknown =>
  s === undefined
    ? undefined
    : JSON.parse(
        JSON.stringify({
          id: s.id,
          raw: s.raw,
          source: s.source,
          sheet: s.sheet,
          rounds: s.rounds.all,
          closed: s.closed,
          notice: s.notice,
          messages: s.messages,
          createdAt: s.createdAt,
          baseDir: s.baseDir,
        }),
      );

const T = (n: number): string => new Date(Date.parse('2025-01-01T00:00:00.000Z') + n * 1000).toISOString();

function must<T>(r: { ok: true; value: T } | { ok: false; errors: readonly unknown[] }): T {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

const open = (raw = demoSurvey(), baseDir: string | null = '/work/survey'): Session =>
  must(Session.open({ raw, baseDir, now: T(0) }));

const sheetOf = (s: Session, answers: Record<string, unknown>, now: string) =>
  must(parseStateBody(s.survey, stateBody(answers), now));

export function sessionRepositoryContract(name: string, make: () => RepositoryHarness): void {
  describe(`${name}：SessionRepository の契約`, () => {
    const withHarness = async (fn: (h: RepositoryHarness) => Promise<void> | void): Promise<void> => {
      const h = make();
      try {
        await fn(h);
      } finally {
        h.cleanup();
      }
    };

    it('保存していないセッションは、undefined', () =>
      withHarness((h) => {
        expect(h.repo.findById(sessionId('nothing-here'))).toBeUndefined();
      }));

    it('集約を丸ごと保存して、丸ごと読み戻せる（送信・処理・「別の案」・終了の、どの段階でも）', () =>
      withHarness((h) => {
        let s = open();
        h.repo.store(s);
        expect(snapshot(h.reopen().findById(s.id))).toEqual(snapshot(s));

        s = must(s.submit(sheetOf(s, someAnswers(), T(1)), T(1))).session;
        h.repo.store(s);
        expect(snapshot(h.reopen().findById(s.id))).toEqual(snapshot(s));

        s = must(
          s.apply(
            {
              round: 1,
              append: [
                { title: '深掘り', questions: [{ id: 'why', type: 'text', title: '理由は？', intent: 'SECRET' }] },
              ],
            },
            T(2),
          ),
        ).session;
        h.repo.store(s);
        const loaded = h.reopen().findById(s.id);
        expect(snapshot(loaded)).toEqual(snapshot(s));
        expect(loaded?.round).toBe(2);
        expect(loaded?.rounds.find(1)?.appliedAt).toBe(T(2));

        s = must(s.submit(sheetOf(s, someAnswers({ why: { value: '手作業' } }), T(3)), T(3))).session;
        s = must(s.apply({ round: 2, message: 'ありがとうございます' }, T(3))).session;
        s = must(s.apply({ message: 'もう 1 つだけです' }, T(3))).session;
        h.repo.store(s);
        expect(snapshot(h.reopen().findById(s.id))).toEqual(snapshot(s));
        expect(
          h
            .reopen()
            .findById(s.id)
            ?.messages.map((m) => [m.id, m.round]),
        ).toEqual([
          [1, 2],
          [2, 2],
        ]);
        s = must(s.apply({ close: { message: 'ありがとうございました' } }, T(4))).session;
        h.repo.store(s);
        expect(snapshot(h.reopen().findById(s.id))).toEqual(snapshot(s));
        expect(h.reopen().findById(s.id)?.closed).toEqual({ by: 'ai', at: T(4), message: 'ありがとうございました' });
      }));

    it('compare：「別の案を見たい」の依頼・案ごとの意見とピン・notice も、読み戻せる', () =>
      withHarness((h) => {
        let s = open(compareSurvey(), null);
        const answers = {
          ui: { value: 'a', notes: { b: '暗い' }, pins: [{ opt: 'a', block: 1, x: 12.5, y: 80, text: 'ここ' }] },
        };
        s = must(
          s.requestMore({ question: 'ui', count: 2, prompt: 'もっと明るい案' }, sheetOf(s, answers, T(1)), T(1)),
        ).session;
        h.repo.store(s);
        const pending = h.reopen().findById(s.id);
        expect(snapshot(pending)).toEqual(snapshot(s));
        expect(pending?.pendingMore).toEqual({ question: 'ui', count: 2 });
        expect(pending?.sheet.answers.ui?.pins?.[0]).toMatchObject({ opt: 'a', block: 1, x: 12.5, y: 80 });

        s = must(s.apply({ round: 1, addOptions: [{ question: 'ui', options: [designOption('c')] }] }, T(2))).session;
        h.repo.store(s);
        const added = h.reopen().findById(s.id);
        expect(snapshot(added)).toEqual(snapshot(s));
        expect(added?.pendingMore).toBeNull();
        expect(added?.survey.questions[0]?.type === 'compare' && added.survey.questions[0].options.length).toBe(3);

        s = must(s.requestMore({ question: 'ui', count: 1, prompt: '' }, s.sheet, T(3))).session;
        s = must(s.apply({ declineMore: 'これ以上は作れません' }, T(4))).session;
        h.repo.store(s);
        const declined = h.reopen().findById(s.id);
        expect(declined?.notice).toBe('これ以上は作れません');
        expect(snapshot(declined)).toEqual(snapshot(s));
      }));

    it('埋め込み前の定義（source）も、読み戻せる。足した節・案は、埋め込み前の形で足される。作り直しで、source を持たない定義になっても、前の source は残らない', () =>
      withHarness((h) => {
        const embedded = '![図](data:image/png;base64,AAAA)';
        let s = must(
          Session.open({
            raw: demoSurvey({ description: embedded }),
            source: demoSurvey({ description: '![図](img/a.png)' }),
            baseDir: '/work',
            now: T(0),
          }),
        );
        h.repo.store(s);
        const loaded = h.reopen().findById(s.id);
        expect(snapshot(loaded)).toEqual(snapshot(s));
        expect(loaded?.source.description).toBe('![図](img/a.png)');
        expect(loaded?.raw.description).toBe(embedded);
        expect(loaded?.hash).toBe(s.hash);

        s = must(
          s.apply(
            {
              append: [{ questions: [{ id: 'fig', type: 'text', title: '図', description: embedded }] }],
              original: {
                append: [{ questions: [{ id: 'fig', type: 'text', title: '図', description: '![図](img/b.png)' }] }],
              },
            },
            T(1),
          ),
        ).session;
        h.repo.store(s);
        const applied = h.reopen().findById(s.id);
        expect(snapshot(applied)).toEqual(snapshot(s));
        expect(JSON.stringify(applied?.source)).toContain('img/b.png');
        expect(JSON.stringify(applied?.source)).not.toContain('base64');
        expect(applied?.hash).toBe(s.hash);

        const fresh = open(demoSurvey({ title: '作り直し' }));
        h.repo.store(fresh);
        const reset = h.reopen().findById(s.id);
        expect(snapshot(reset)).toEqual(snapshot(fresh));
        expect(reset?.source).toEqual(reset?.raw);
      }));

    it('保存し直すと、前のものを置き換える（自動保存・作り直し）', () =>
      withHarness((h) => {
        let s = open();
        s = must(s.submit(sheetOf(s, someAnswers(), T(1)), T(1))).session;
        s = must(s.submit(sheetOf(s, someAnswers(), T(2)), T(2))).session;
        h.repo.store(s);
        h.repo.store(s.withSheet(sheetOf(s, someAnswers({ tool: { value: 'paper' } }), T(3))));
        expect(h.reopen().findById(s.id)?.sheet.answers.tool?.value).toBe('paper');
        expect(h.reopen().findById(s.id)?.rounds.length).toBe(1);

        const fresh = open(demoSurvey({ title: '作り直し' }));
        h.repo.store(fresh);
        const loaded = h.reopen().findById(s.id);
        expect(loaded?.survey.title).toBe('作り直し');
        expect(loaded?.rounds.length).toBe(0);
        expect(loaded?.sheet.answers).toEqual({});
        expect(snapshot(loaded)).toEqual(snapshot(fresh));
      }));

    it('セッションごとに、独立している', () =>
      withHarness((h) => {
        const a = open();
        const b = open(demoSurvey({ id: 'other-one', title: '別' }));
        h.repo.store(a);
        h.repo.store(b);
        h.repo.store(must(a.submit(sheetOf(a, someAnswers(), T(1)), T(1))).session);
        expect(h.reopen().findById(b.id)?.rounds.length).toBe(0);
        expect(h.reopen().findById(a.id)?.rounds.length).toBe(1);
      }));
  });

  describe(`${name}：SessionLock の契約`, () => {
    it('同じセッションの「読む → 変える → 書く」は、重ならない（失われた更新がない）', async () => {
      const h = make();
      try {
        const s = open();
        h.repo.store(s);
        const id = s.id;
        const ticks = 12;
        await Promise.all(
          Array.from({ length: ticks }, (_, i) =>
            h.lock.exclusive(id, async () => {
              const cur = h.repo.findById(id);
              if (cur === undefined) throw new Error('ない');
              // 読んだあと、ほかの処理に順番を譲る（ロックがなければ、ここで割り込まれて、更新が失われる）
              await Promise.resolve();
              await Promise.resolve();
              const sheet = { ...cur.sheet, respondent: `${cur.sheet.respondent}${i % 10}` };
              h.repo.store(cur.withSheet(sheet));
            }),
          ),
        );
        expect(h.repo.findById(id)?.sheet.respondent.length).toBe(ticks);
      } finally {
        h.cleanup();
      }
    });

    it('失敗した処理のあとも、ロックは外れる。別のセッションは、待たない', async () => {
      const h = make();
      try {
        const a = sessionId('lock-a');
        const b = sessionId('lock-b');
        await expect(h.lock.exclusive(a, () => Promise.reject(new Error('失敗')))).rejects.toThrow('失敗');
        expect(await h.lock.exclusive(a, () => 'ok')).toBe('ok');
        let release: () => void = () => {};
        const held = h.lock.exclusive(a, () => new Promise<void>((resolve) => (release = resolve)));
        expect(await h.lock.exclusive(b, () => 'free')).toBe('free');
        release();
        await held;
      } finally {
        h.cleanup();
      }
    });
  });
}

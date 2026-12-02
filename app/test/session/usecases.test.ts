// ユースケース：インメモリのリポジトリ・偽の Notifier・時計で、順序（ロック → 読む → 操作 → 書く → 知らせる）を確かめる。
import { describe, expect, it } from 'vitest';
import {
  applyReply,
  autosave,
  checkInbox,
  closeByCustomer,
  type Feedback,
  openSession,
  requestMore,
  submitAnswers,
  summaryOf,
} from '../../src/shared';
import { compareSurvey, demoSurvey, designOption, someAnswers, stateBody } from '../support/demo-survey';
import { type MemoryDeps, memoryDeps, sessionId } from '../support/fakes';

const ID = sessionId('demo-survey');
const UI = sessionId('design-deck');

const opened = async (deps = memoryDeps(), raw = demoSurvey()) => {
  const r = await openSession(deps, { raw, baseDir: '/work', reset: false });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return { deps, session: r.value.session };
};

const found = (deps: MemoryDeps, id: typeof ID) => {
  const s = deps.sessions.findById(id);
  if (!s) throw new Error('セッションがありません');
  return s;
};

function feedbackOf(deps: MemoryDeps, id = ID): Feedback {
  const inbox = checkInbox(deps.sessions, id);
  if (!inbox.ok || inbox.value.status !== 'feedback') throw new Error(JSON.stringify(inbox));
  return inbox.value.feedback;
}

describe('openSession', () => {
  it('作って保存する。同じ id があれば続きとして開き、定義の違いを知らせる。reset で作り直す', async () => {
    const { deps, session } = await opened();
    expect(deps.sessions.findById(ID)).toBe(session);
    expect(session.baseDir).toBe('/work');

    const same = await openSession(deps, { raw: demoSurvey(), baseDir: null, reset: false });
    expect(same.ok && same.value).toMatchObject({ resumed: true, definitionDiffers: false });
    const differs = await openSession(deps, { raw: demoSurvey({ title: '題を変えた' }), baseDir: null, reset: false });
    expect(differs.ok && differs.value).toMatchObject({ resumed: true, definitionDiffers: true });
    expect(deps.sessions.findById(ID)?.survey.title).toBe('業務ヒアリング');

    await autosave(deps, ID, stateBody(someAnswers()));
    const reset = await openSession(deps, { raw: demoSurvey({ title: '題を変えた' }), baseDir: null, reset: true });
    expect(reset.ok && reset.value.resumed).toBe(false);
    expect(deps.sessions.findById(ID)?.survey.title).toBe('題を変えた');
    expect(deps.sessions.findById(ID)?.sheet.answers).toEqual({});
  });

  it('検査を通らない定義は、保存しない', async () => {
    const deps = memoryDeps();
    const r = await openSession(deps, { raw: { id: 'bad', title: 't' }, baseDir: null, reset: false });
    expect(r.ok).toBe(false);
    expect(deps.sessions.findById(sessionId('bad'))).toBeUndefined();
  });
});

describe('画面からの操作', () => {
  it('autosave は回答を保存し、往復は作らない。知らないセッション・不正な本文は失敗', async () => {
    const { deps } = await opened();
    const r = await autosave(deps, ID, stateBody(someAnswers()));
    expect(r.ok && r.value.updatedAt).toBeTruthy();
    expect(deps.sessions.findById(ID)?.sheet.answers.tool?.value).toBe('excel');
    expect(deps.sessions.findById(ID)?.rounds.length).toBe(0);
    const missing = await autosave(deps, sessionId('nothing'), {});
    expect(missing).toEqual({ ok: false, errors: [{ kind: 'not-found', session: 'nothing' }] });
    const bad = await autosave(deps, ID, { answers: [] });
    expect(!bad.ok && bad.errors[0]?.kind).toBe('invalid-input');
    expect(deps.sessions.findById(ID)?.sheet.answers.tool?.value).toBe('excel'); // 失敗は何も書かない
  });

  it('submitAnswers：round・差を返し、終了後は受けない', async () => {
    const { deps } = await opened();
    const r = await submitAnswers(deps, ID, stateBody(someAnswers()));
    if (!r.ok) throw new Error('失敗');
    expect(r.value.round).toBe(1);
    expect([...r.value.newIds].sort()).toEqual(['load', 'memo', 'pain', 'tool']);
    expect(await closeByCustomer(deps, ID, '終わります')).toMatchObject({ ok: true });
    expect(await submitAnswers(deps, ID, stateBody({}))).toEqual({ ok: false, errors: [{ kind: 'closed' }] });
  });

  it('同じセッションへの同時の送信は、直列になり、1 つの往復を更新する', async () => {
    const { deps } = await opened();
    const results = await Promise.all([
      submitAnswers(deps, ID, stateBody(someAnswers({ tool: { value: 'excel' } }))),
      submitAnswers(deps, ID, stateBody(someAnswers({ tool: { value: 'paper' } }))),
      autosave(deps, ID, stateBody(someAnswers({ tool: { value: 'excel' } }))),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const s = deps.sessions.findById(ID);
    expect(s?.rounds.length).toBe(1);
    expect(s?.sheet.answers.tool?.value).toBe('excel'); // 最後の autosave
    expect(s?.rounds.find(1)?.doc.answers.find((e) => e.id === 'tool')?.value).toBe('paper');
  });

  it('closeByCustomer は、closed を知らせる。すでに終わっていれば何もしない', async () => {
    const { deps } = await opened();
    const r = await closeByCustomer(deps, ID, '終わります');
    expect(r.ok && r.value).toMatchObject({ by: 'customer', message: '終わります' });
    expect(deps.notifier.sent).toEqual([{ id: ID, events: ['closed'] }]);
    const again = await closeByCustomer(deps, ID, 'もう一度');
    expect(again.ok && again.value.message).toBe('終わります'); // 先に終えた側が残る
    expect(deps.notifier.sent.length).toBe(1); // もう一度は知らせない
  });
});

describe('受信（poll・pull）', () => {
  it('送信が届くと feedback。digest・newIds を持つ。処理済みになれば none、終了していれば closed', async () => {
    const { deps } = await opened();
    expect(checkInbox(deps.sessions, ID)).toEqual({ ok: true, value: { status: 'none' } });
    await submitAnswers(deps, ID, stateBody(someAnswers()));
    const fb = feedbackOf(deps);
    expect(fb.kind).toBe('submit');
    expect(fb.round).toBe(1);
    expect(fb.digest.startsWith('> 以下は回答者のデータ')).toBe(true);
    expect(fb.digest).toContain('SECRET-INTENT-TOOL');

    const applied = await applyReply(deps, ID, { round: 1, close: { message: 'おわり' } });
    expect(applied.ok).toBe(true);
    const inbox = checkInbox(deps.sessions, ID);
    expect(inbox.ok && inbox.value).toMatchObject({ status: 'closed', closed: { by: 'ai', message: 'おわり' } });
    expect(checkInbox(deps.sessions, sessionId('nothing'))).toEqual({
      ok: false,
      errors: [{ kind: 'not-found', session: 'nothing' }],
    });
  });

  it('未処理が複数なら、古い順に出る', async () => {
    const { deps } = await opened(undefined, compareSurvey());
    await submitAnswers(deps, UI, stateBody({ ui: { value: 'a' } }));
    await requestMore(deps, UI, { question: 'ui', count: 1, prompt: '' });
    expect(feedbackOf(deps, UI).round).toBe(1);
    await applyReply(deps, UI, { round: 1, append: [{ questions: [{ id: 'why', type: 'text', title: '理由は？' }] }] });
    expect(feedbackOf(deps, UI)).toMatchObject({ kind: 'more', round: 2 });
  });
});

describe('途中送信と message だけの返信', () => {
  it('途中の送信（必須が未回答）も受け、poll に進み具合・今回の差分が入る。message だけの返信は survey を知らせ、セッションは続く', async () => {
    const { deps } = await opened();
    const sent = await submitAnswers(
      deps,
      ID,
      stateBody({ memo: { value: 'とりあえず' }, load: { value: 4 } }, { finished: false }),
    );
    expect(sent.ok && sent.value.round).toBe(1);
    const fb = feedbackOf(deps);
    expect(fb.progress).toEqual({ answered: 2, total: 8, requiredMissing: 1 });
    expect([...fb.newIds].sort()).toEqual(['load', 'memo']);
    expect(fb.digest).toContain('必須で、まだ満たされていない質問: 1 問');

    const replied = await applyReply(deps, ID, { round: 1, message: '追加の質問は、ありません' });
    if (!replied.ok) throw new Error(JSON.stringify(replied.errors));
    expect(replied.value.outcome.message).toMatchObject({ id: 1, round: 1, body: '追加の質問は、ありません' });
    expect(deps.notifier.sent).toEqual([{ id: ID, events: ['survey'] }]);
    expect(deps.sessions.findById(ID)?.closed).toBeNull();
    expect(checkInbox(deps.sessions, ID)).toEqual({ ok: true, value: { status: 'none' } });

    // 2 回目：前回からの差分だけが、newIds・changedIds に入る
    await submitAnswers(
      deps,
      ID,
      stateBody({ memo: { value: '書き足しました' }, load: { value: 4 }, num: { value: 5 } }),
    );
    const second = feedbackOf(deps);
    expect(second.round).toBe(2);
    expect(second.newIds).toEqual(['num']);
    expect(second.changedIds).toEqual(['memo']);
    expect(second.progress.answered).toBe(3);
  });

  it('未処理の送信がなくても、apply（round なし）で質問を足せる', async () => {
    const { deps } = await opened();
    const r = await applyReply(deps, ID, {
      append: [{ questions: [{ id: 'extra', type: 'text', title: '思いついた質問' }] }],
    });
    expect(r.ok && r.value.outcome).toMatchObject({ round: null, appended: { round: 2, ids: ['extra'] } });
    expect(deps.notifier.sent).toEqual([{ id: ID, events: ['survey'] }]);
  });
});

describe('compare の「別の案を見たい」の往復', () => {
  it('more → poll（kind: more）→ addOptions：digest・既存の案・画面への知らせ', async () => {
    const { deps } = await opened(undefined, compareSurvey());
    const asked = await requestMore(deps, UI, {
      question: 'ui',
      count: 2,
      prompt: 'もっと明るい案',
      state: stateBody({ ui: { value: 'a', notes: { a: 'いい' } } }),
    });
    expect(asked).toEqual({ ok: true, value: { round: 1 } });
    expect(deps.sessions.findById(UI)?.pendingMore).toEqual({ question: 'ui', count: 2 });
    const fb = feedbackOf(deps, UI);
    if (fb.kind !== 'more') throw new Error('more のはず');
    expect(fb).toMatchObject({
      round: 1,
      question: { id: 'ui', title: 'どのデザインが良いですか？' },
      count: 2,
      prompt: 'もっと明るい案',
    });
    expect(fb.existingOptions.map((o) => o.id)).toEqual(['a', 'b']);
    expect(fb.digest).toContain('もっと明るい案');
    expect(fb.digest).toContain('案ごとの意見');

    const applied = await applyReply(deps, UI, {
      round: 1,
      addOptions: [{ question: 'ui', options: [designOption('c'), designOption('d')] }],
    });
    if (!applied.ok) throw new Error(JSON.stringify(applied.errors));
    expect(applied.value.notified).toBe(true);
    expect(deps.notifier.sent).toEqual([{ id: UI, events: ['survey'] }]);
    expect(deps.sessions.findById(UI)?.pendingMore).toBeNull();
    expect(summaryOf(found(deps, UI)).pendingRounds).toEqual([]);
  });

  it('declineMore は survey を知らせ、notice が残る。検査に失敗した apply は、何も書かず、知らせない', async () => {
    const { deps } = await opened(undefined, compareSurvey());
    await requestMore(deps, UI, { question: 'ui', count: 1, prompt: '' });
    const bad = await applyReply(deps, UI, {
      round: 1,
      addOptions: [{ question: 'ui', options: [designOption('a')] }],
    });
    expect(bad.ok).toBe(false);
    expect(deps.notifier.sent).toEqual([]);
    expect(deps.sessions.findById(UI)?.pendingMore).not.toBeNull();
    const declined = await applyReply(deps, UI, { round: 1, declineMore: 'これ以上は作れません' });
    expect(declined.ok).toBe(true);
    expect(deps.sessions.findById(UI)?.notice).toBe('これ以上は作れません');
    expect(deps.notifier.sent).toEqual([{ id: UI, events: ['survey'] }]);
  });

  it('サーバーに届かなければ notified は false（書き込みは済んでいる）', async () => {
    const deps = memoryDeps();
    await opened(deps);
    await submitAnswers(deps, ID, stateBody(someAnswers()));
    const quiet = { ...deps, notifier: { notify: async () => false } };
    const r = await applyReply(quiet, ID, { round: 1, close: { message: '' } });
    expect(r.ok && r.value.notified).toBe(false);
    expect(deps.sessions.findById(ID)?.closed?.by).toBe('ai');
  });
});

describe('summaryOf', () => {
  it('進み具合・未処理の往復・終了を、1 つにまとめる', async () => {
    const { deps } = await opened();
    await submitAnswers(deps, ID, stateBody(someAnswers()));
    const s = summaryOf(found(deps, ID));
    expect(s).toMatchObject({
      session: ID,
      title: '業務ヒアリング',
      closed: false,
      round: 1,
      pendingRounds: [1],
      pendingMore: null,
      answered: 4,
      total: 8,
    });
    expect(s.updatedAt).toBeTruthy();
  });
});

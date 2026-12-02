// Session（集約）の単体テスト：インメモリ・純粋。submit → apply → close、more → addOptions / declineMore、不変条件。
import { describe, expect, it } from 'vitest';
import { hashSurvey, parseStateBody, type Reply, Session, type SessionError, type SurveyJson } from '../../src/shared';
import { compareSurvey, demoSurvey, designOption, sectionAt, someAnswers, stateBody } from '../support/demo-survey';

const T0 = '2025-01-01T00:00:00.000Z';
const T1 = '2025-01-01T00:01:00.000Z';
const T2 = '2025-01-01T00:02:00.000Z';

function open(raw: SurveyJson = demoSurvey()): Session {
  const r = Session.open({ raw, baseDir: null, now: T0 });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

function sheetOf(s: Session, answers: Record<string, unknown>, now = T1) {
  const r = parseStateBody(s.survey, stateBody(answers), now);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

function ok<T>(r: { ok: true; value: T } | { ok: false; errors: readonly SessionError[] }): T {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

function errorsOf(r: { ok: boolean; errors?: readonly SessionError[] }): SessionError[] {
  if (r.ok) throw new Error('成功してはいけません');
  return [...(r.errors ?? [])];
}

const section = (id: string, extra: Record<string, unknown> = {}) => ({
  title: '深掘り',
  questions: [{ id, type: 'text', title: '理由は？', intent: 'SECRET-INTENT-WHY', ...extra }],
});

describe('Session.open', () => {
  it('検査を通った定義だけで作る（通らなければ、問題をすべて返す）', () => {
    const bad = Session.open({ raw: { id: 'x', title: 't', sections: [{ questions: [] }] }, baseDir: null, now: T0 });
    expect(bad.ok).toBe(false);
    const s = open();
    expect(s.id).toBe('demo-survey');
    expect(s.rounds.length).toBe(0);
    expect(s.closed).toBeNull();
    expect(s.waiting).toBe(false);
    expect(s.pendingMore).toBeNull();
    expect(s.round).toBe(1);
    expect(s.hash).toBe(hashSurvey(demoSurvey()));
  });
});

describe('submit → apply → close', () => {
  it('送信が round 1 の未処理になり、再送信は同じ round を更新する', () => {
    const s0 = open();
    const first = ok(s0.submit(sheetOf(s0, someAnswers()), T1));
    expect(first.round.n).toBe(1);
    expect(first.round.kind).toBe('submit');
    expect([...first.round.newIds].sort()).toEqual(['load', 'memo', 'pain', 'tool']);
    expect(first.round.changedIds).toEqual([]);
    expect(first.session.waiting).toBe(true);
    expect(first.session.pendingRound).toBe(1);
    expect(s0.rounds.length).toBe(0); // 元の集約は変わらない（不変）

    const again = ok(first.session.submit(sheetOf(s0, someAnswers({ tool: { value: 'paper' } }), T2), T2));
    expect(again.round.n).toBe(1);
    expect(again.session.rounds.length).toBe(1);
    expect(again.round.submittedAt).toBe(T2);
    expect(again.session.sheet.answers.tool?.value).toBe('paper');
  });

  it('apply（append）で round が処理済みになり、足した節は round 2 になる。intent は定義に残る', () => {
    const s0 = open();
    const sent = ok(s0.submit(sheetOf(s0, someAnswers()), T1)).session;
    const r = ok(sent.apply({ round: 1, append: [section('why', { showIf: { q: 'tool', is: 'excel' } })] }, T2));
    expect(r.outcome.round).toBe(1);
    expect(r.outcome.appended).toEqual({ round: 2, sections: 1, ids: ['why'] });
    expect(r.outcome.closed).toBe(false);
    expect(r.session.waiting).toBe(false);
    expect(r.session.round).toBe(2);
    expect(r.session.rounds.find(1)?.appliedAt).toBe(T2);
    expect(r.session.survey.sections[2]?.round).toBe(2);
    expect(JSON.stringify(r.session.raw)).toContain('SECRET-INTENT-WHY');
    expect(r.session.hash).not.toBe(sent.hash);
    expect(sent.round).toBe(1); // 元は変わらない
  });

  it('round 2 の送信は、前の送信との差（新しく答えた・直された）を持つ', () => {
    const s0 = open();
    let s = ok(s0.submit(sheetOf(s0, someAnswers({ tool: { value: 'paper' } })), T1)).session;
    s = ok(s.apply({ round: 1, append: [section('why')] }, T1)).session;
    const sent = ok(s.submit(sheetOf(s, someAnswers({ why: { value: '手作業だから' } }), T2), T2));
    expect(sent.round.n).toBe(2);
    expect(sent.round.newIds).toEqual(['why']);
    expect(sent.round.changedIds).toEqual(['tool']);
    expect(sent.session.rounds.previousDoc(2)).toBe(sent.session.rounds.find(1)?.doc);
  });

  it('終えると、以後の送信・返信・「別の案」を受けない。もう一度終えても、先の終了が残る。自動保存は続けられる', () => {
    const s0 = open(compareSurvey());
    const closed = ok(s0.apply({ close: { message: 'ありがとうございました' } }, T1)).session;
    expect(closed.closed).toEqual({ by: 'ai', at: T1, message: 'ありがとうございました' });
    expect(closed.close('customer', 'もう一度', T2)).toBe(closed);
    const sheet = sheetOf(closed, {});
    expect(errorsOf(closed.submit(sheet, T2))).toEqual([{ kind: 'closed' }]);
    expect(errorsOf(closed.apply({ close: { message: '' } }, T2))).toEqual([{ kind: 'closed' }]);
    expect(errorsOf(closed.requestMore({ question: 'ui', count: 1, prompt: '' }, sheet, T2))).toEqual([
      { kind: 'closed' },
    ]);
    expect(closed.withSheet(sheet).sheet).toBe(sheet);
  });

  it('画面からの終了（customer）は、終了の主体を残す', () => {
    const s = open().close('customer', '終わります', T1);
    expect(s.closed).toEqual({ by: 'customer', at: T1, message: '終わります' });
  });

  it('append と close を、同時に返せる', () => {
    const s0 = open();
    const sent = ok(s0.submit(sheetOf(s0, someAnswers()), T1)).session;
    const r = ok(sent.apply({ round: 1, append: [section('why')], close: { message: '以上です' } }, T2));
    expect(r.outcome.closed).toBe(true);
    expect(r.session.closed?.message).toBe('以上です');
    expect(r.session.survey.questions.some((q) => q.id === 'why')).toBe(true);
  });
});

describe('apply の検査（通らなければ、何も変えない）', () => {
  const s0 = open();
  const sent = ok(s0.submit(sheetOf(s0, someAnswers()), T1)).session;
  const apply = (reply: Reply) => errorsOf(sent.apply(reply, T2));

  it('質問 id の再利用・節の中の重複・参照先のない showIf・選択肢の不足', () => {
    const reused = apply({ round: 1, append: [section('tool')] });
    expect(reused).toEqual([{ kind: 'question-id-reused', path: 'append[0].questions[0](tool).id', id: 'tool' }]);

    const inner = apply({
      round: 1,
      append: [
        {
          questions: [
            { id: 'x1', type: 'text', title: 'a' },
            { id: 'x1', type: 'text', title: 'b' },
          ],
        },
      ],
    });
    expect(inner.some((e) => e.kind === 'invalid-definition' && e.message.includes('重複'))).toBe(true);

    const ref = apply({ round: 1, append: [section('x2', { showIf: { q: 'no-such', is: 1 } })] });
    expect(ref.some((e) => e.kind === 'invalid-definition' && e.message.includes('no-such'))).toBe(true);
    expect(ref.every((e) => e.kind !== 'invalid-definition' || e.path.startsWith('append[0]'))).toBe(true);

    const few = apply({
      round: 1,
      append: [{ questions: [{ id: 'x3', type: 'single', title: '足りない', options: ['だけ'] }] }],
    });
    expect(few.length).toBeGreaterThan(0);
  });

  it('節の id の再利用', () => {
    const errors = apply({
      round: 1,
      append: [{ id: 's1', title: '同じ節', questions: [{ id: 'z', type: 'text', title: 'a' }] }],
    });
    expect(errors).toEqual([{ kind: 'section-id-reused', path: 'append[0]', id: 's1' }]);
  });

  it('何もしない返信・存在しない round・未処理が複数のときの round 省略', () => {
    expect(apply({ round: 1 })).toEqual([{ kind: 'empty-reply' }]);
    expect(apply({ round: 9, close: { message: '' } })).toEqual([{ kind: 'unknown-round', round: 9, pending: [1] }]);

    const noPending = ok(sent.apply({ round: 1, append: [section('why')] }, T2)).session;
    // 未処理がなければ、round は省略できる（自発的に足す）
    expect(ok(noPending.apply({ append: [section('more1')] }, T2)).outcome.round).toBeNull();
  });

  it('検査に失敗した返信は、集約を変えない（定義・往復・終了）', () => {
    expect(apply({ round: 1, append: [section('tool')], close: { message: 'x' } }).length).toBe(1);
    expect(sent.closed).toBeNull();
    expect(sent.rounds.find(1)?.appliedAt).toBeNull();
    expect(sent.survey.sections.length).toBe(2);
  });
});

describe('「別の案を見たい」（more）', () => {
  const base = open(compareSurvey());
  const ask = (s: Session, count = 2, prompt = 'もっと明るい案を', now = T1) =>
    ok(s.requestMore({ question: 'ui', count, prompt }, sheetOf(s, {}), now));

  it('依頼が round になり、pendingMore が立つ。再送は同じ round を更新する', () => {
    const asked = ask(base);
    expect(asked.round).toMatchObject({
      n: 1,
      kind: 'more',
      question: 'ui',
      count: 2,
      prompt: 'もっと明るい案を',
      appliedAt: null,
    });
    expect(asked.session.pendingMore).toEqual({ question: 'ui', count: 2 });
    expect(asked.session.waiting).toBe(false); // 「AI に送る」の待ちとは別
    const resent = ask(asked.session, 3, '別の方向で', T2);
    expect(resent.round.n).toBe(1);
    expect(resent.session.rounds.length).toBe(1);
    expect(resent.session.pendingMore).toEqual({ question: 'ui', count: 3 });
  });

  it('compare 以外・知らない質問・allowMore: false は、断る', () => {
    const s = open(demoSurvey());
    expect(errorsOf(s.requestMore({ question: 'tool', count: 1, prompt: '' }, sheetOf(s, {}), T1))).toEqual([
      { kind: 'not-compare', question: 'tool' },
    ]);
    expect(errorsOf(s.requestMore({ question: 'nope', count: 1, prompt: '' }, sheetOf(s, {}), T1))).toEqual([
      { kind: 'unknown-question', question: 'nope' },
    ]);
    const off = open(
      compareSurvey({
        sections: [
          {
            questions: [
              {
                id: 'ui',
                type: 'compare',
                title: 't',
                allowMore: false,
                options: [designOption('a'), designOption('b')],
              },
            ],
          },
        ],
      }),
    );
    expect(errorsOf(off.requestMore({ question: 'ui', count: 1, prompt: '' }, sheetOf(off, {}), T1))).toEqual([
      { kind: 'more-not-allowed', question: 'ui' },
    ]);
  });

  it('別の質問の依頼が処理待ちのうちは、受けない', () => {
    const two = open({
      id: 'two',
      title: 't',
      sections: [
        {
          questions: [
            { id: 'ui', type: 'compare', title: 'a', options: [designOption('a'), designOption('b')] },
            { id: 'logo', type: 'compare', title: 'b', options: [designOption('x'), designOption('y')] },
          ],
        },
      ],
    });
    const asked = ok(two.requestMore({ question: 'ui', count: 1, prompt: '' }, sheetOf(two, {}), T1)).session;
    expect(errorsOf(asked.requestMore({ question: 'logo', count: 1, prompt: '' }, sheetOf(two, {}), T2))).toEqual([
      { kind: 'more-pending', question: 'ui' },
    ]);
  });

  it('addOptions：案を足し、round を処理済みにして、pendingMore と notice を消す', () => {
    const asked = ask(base).session;
    const r = ok(
      asked.apply({ round: 1, addOptions: [{ question: 'ui', options: [designOption('c'), designOption('d')] }] }, T2),
    );
    expect(r.outcome.addedOptions).toEqual([{ question: 'ui', ids: ['c', 'd'], total: 4 }]);
    expect(r.session.pendingMore).toBeNull();
    expect(r.session.notice).toBeNull();
    expect(r.session.rounds.find(1)?.appliedAt).toBe(T2);
    const q = r.session.survey.questions[0];
    expect(q?.type === 'compare' && q.options.map((o) => o.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(JSON.stringify(r.session.raw)).toContain('SECRET-INTENT-UI');
  });

  it('declineMore：理由が notice になる。次の依頼で notice は消える', () => {
    const asked = ask(base).session;
    const declined = ok(asked.apply({ round: 1, declineMore: '案を作れませんでした' }, T2));
    expect(declined.outcome.declined).toBe('案を作れませんでした');
    expect(declined.session.notice).toBe('案を作れませんでした');
    expect(declined.session.pendingMore).toBeNull();
    const again = ok(declined.session.requestMore({ question: 'ui', count: 1, prompt: '' }, sheetOf(base, {}), T2));
    expect(again.session.notice).toBeNull();
    expect(again.round.n).toBe(2);
  });

  it('「別の案」の round には、addOptions か declineMore が要る。declineMore は、その依頼にだけ使える。同時には渡せない', () => {
    const asked = ask(base).session;
    expect(errorsOf(asked.apply({ round: 1, append: [section('why')] }, T2))).toEqual([
      { kind: 'more-needs-reply', round: 1 },
    ]);
    expect(errorsOf(asked.apply({ round: 1, close: { message: '' } }, T2))).toEqual([
      { kind: 'more-needs-reply', round: 1 },
    ]);
    expect(errorsOf(base.apply({ declineMore: '理由' }, T2))).toEqual([{ kind: 'no-more-to-decline' }]);
    expect(
      errorsOf(
        asked.apply(
          { round: 1, declineMore: '理由', addOptions: [{ question: 'ui', options: [designOption('c')] }] },
          T2,
        ),
      ),
    ).toEqual([{ kind: 'add-and-decline' }]);
    // declineMore と close は、同時に返せる
    const both = ok(asked.apply({ round: 1, declineMore: '理由', close: { message: '終わり' } }, T2));
    expect(both.session.closed?.message).toBe('終わり');
  });

  it('addOptions の検査：compare だけ・id の重複・8 案まで・preview の欠け（何も変えない）', () => {
    const apply = (reply: Reply) => errorsOf(base.apply(reply, T2));
    expect(apply({ addOptions: [{ question: 'nope', options: [designOption('c')] }] })).toEqual([
      { kind: 'unknown-question', question: 'nope' },
    ]);
    const demo = open(demoSurvey());
    expect(errorsOf(demo.apply({ addOptions: [{ question: 'tool', options: [designOption('c')] }] }, T2))).toEqual([
      { kind: 'not-compare', question: 'tool' },
    ]);
    expect(apply({ addOptions: [{ question: 'ui', options: [designOption('a')] }] })).toEqual([
      { kind: 'option-id-reused', path: 'addOptions[0].options[0].id', question: 'ui', id: 'a' },
    ]);
    const seven = ['c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id) => designOption(id));
    expect(apply({ addOptions: [{ question: 'ui', options: seven }] })).toEqual([
      { kind: 'too-many-options', question: 'ui', total: 9, max: 8 },
    ]);
    const noPreview = apply({ addOptions: [{ question: 'ui', options: [{ id: 'c', label: '案 C' }] }] });
    expect(
      noPreview.some((e) => e.kind === 'invalid-definition' && e.path.startsWith('addOptions[0].options[0]')),
    ).toBe(true);
    expect(base.survey.questions[0]?.type === 'compare' && base.survey.questions[0].options.length).toBe(2);
  });

  it('ちょうど 8 案までは足せる。続けて同じ質問へ足した分も、合計で数える', () => {
    const six = ['c', 'd', 'e', 'f', 'g', 'h'].map((id) => designOption(id));
    const r = ok(base.apply({ addOptions: [{ question: 'ui', options: six }] }, T2));
    expect(r.outcome.addedOptions?.[0]?.total).toBe(8);
    const split = base.apply(
      {
        addOptions: [
          { question: 'ui', options: six.slice(0, 4) },
          { question: 'ui', options: six.slice(4).concat(designOption('i')) },
        ],
      },
      T2,
    );
    expect(errorsOf(split)).toEqual([{ kind: 'too-many-options', question: 'ui', total: 9, max: 8 }]);
  });

  it('未処理が複数（送信と依頼）のときは round が必要。古い順に処理できる', () => {
    const s0 = open(compareSurvey());
    const sent = ok(s0.submit(sheetOf(s0, { ui: { value: 'a' } }), T1)).session;
    const asked = ok(
      sent.requestMore({ question: 'ui', count: 1, prompt: '' }, sheetOf(s0, { ui: { value: 'a' } }), T2),
    ).session;
    expect(asked.rounds.pending().map((r) => r.n)).toEqual([1, 2]);
    expect(asked.rounds.oldestPending()?.n).toBe(1);
    expect(errorsOf(asked.apply({ append: [section('why')] }, T2))).toEqual([
      { kind: 'round-required', pending: [1, 2] },
    ]);
    const first = ok(asked.apply({ round: 1, append: [section('why')] }, T2)).session;
    expect(first.pendingMore).toEqual({ question: 'ui', count: 1 });
    expect(first.waiting).toBe(false);
    // 1 つだけ残れば、round は省略できる（more の round なので、addOptions か declineMore が要る）
    expect(errorsOf(first.apply({ append: [section('why2')] }, T2))).toEqual([{ kind: 'more-needs-reply', round: 2 }]);
  });
});

describe('途中送信・メッセージだけの返信・非同期の追加（AI モードの流れ）', () => {
  it('全問に答える前でも、必須の未回答があっても、送れる（終了後以外は、いつでも）', () => {
    const s0 = open();
    expect(s0.survey.questions.find((q) => q.id === 'tool')?.required).toBe(true);
    const partial = ok(s0.submit(sheetOf(s0, { memo: { value: 'とりあえず' } }), T1));
    expect(partial.round.n).toBe(1);
    expect(partial.round.doc.progress.requiredMissing).toBe(1);
    expect(partial.round.doc.status).toBe('partial');
    expect(partial.session.waiting).toBe(true);
    // 返事を待つ間に、答え足して送り直せる（同じ round を更新する）
    const more = ok(partial.session.submit(sheetOf(s0, someAnswers({ memo: { value: 'とりあえず' } }), T2), T2));
    expect(more.round.n).toBe(1);
    expect(more.round.doc.progress.requiredMissing).toBe(0);
    // 空の送信でも受ける
    expect(ok(s0.submit(sheetOf(s0, {}), T2)).round.newIds).toEqual([]);
  });

  it('message だけの返信：round は処理済みになるが、セッションは続く（質問は増えず、終わらない）', () => {
    const s0 = open();
    const sent = ok(s0.submit(sheetOf(s0, someAnswers()), T1)).session;
    const r = ok(sent.apply({ round: 1, message: '**ここまでで十分です。** 追加の質問は、ありません。' }, T2));
    expect(r.outcome).toMatchObject({ round: 1, appended: null, addedOptions: null, declined: null, closed: false });
    expect(r.outcome.message).toEqual({
      id: 1,
      round: 1,
      at: T2,
      body: '**ここまでで十分です。** 追加の質問は、ありません。',
    });
    expect(r.session.messages).toEqual([r.outcome.message]);
    expect(r.session.closed).toBeNull();
    expect(r.session.waiting).toBe(false);
    expect(r.session.rounds.find(1)?.appliedAt).toBe(T2);
    expect(r.session.survey.questions.length).toBe(sent.survey.questions.length);
    expect(r.session.hash).toBe(sent.hash); // 定義は、変わらない
    // 続けて、送り直せる（新しい round）
    const again = ok(r.session.submit(sheetOf(s0, someAnswers({ num: { value: 3 } }), T2), T2));
    expect(again.round.n).toBe(2);
    expect(again.round.newIds).toEqual(['num']);
  });

  it('message は append・close と、同時に書ける。close.message とは別物', () => {
    const s0 = open();
    const sent = ok(s0.submit(sheetOf(s0, someAnswers()), T1)).session;
    const both = ok(sent.apply({ round: 1, message: '詳しく教えてください', append: [section('why')] }, T2));
    expect(both.outcome.appended?.ids).toEqual(['why']);
    expect(both.session.messages.map((m) => m.body)).toEqual(['詳しく教えてください']);
    const end = ok(both.session.apply({ message: 'ありがとうございました', close: { message: '終了です' } }, T2));
    expect(end.session.closed?.message).toBe('終了です');
    expect(end.session.messages.map((m) => m.body)).toEqual(['詳しく教えてください', 'ありがとうございました']);
  });

  it('未処理の送信がなくても（round なし）、いつでも質問を足せる。message の round は、いまある往復の数（送信前は 0）', () => {
    const s0 = open();
    const early = ok(s0.apply({ message: 'はじめに', append: [section('why')] }, T1));
    expect(early.outcome.round).toBeNull();
    expect(early.outcome.appended).toEqual({ round: 2, sections: 1, ids: ['why'] });
    expect(early.session.messages[0]).toMatchObject({ id: 1, round: 0 });
    const sent = ok(early.session.submit(sheetOf(early.session, someAnswers(), T1), T1)).session;
    const done = ok(sent.apply({ round: 1, message: '確認しました' }, T2)).session;
    expect(done.rounds.pending()).toEqual([]);
    // 全部処理したあとも、思いついたら、足せる
    const later = ok(done.apply({ append: [section('later')], message: '1 つだけ追加です' }, T2));
    expect(later.outcome.round).toBeNull();
    expect(later.session.survey.questions.map((q) => q.id)).toContain('later');
    expect(later.session.messages.map((m) => [m.id, m.round])).toEqual([
      [1, 0],
      [2, 1],
      [3, 1],
    ]);
  });

  it('履歴は最新の 50 件まで。番号は戻らない', () => {
    let s = open();
    for (let i = 1; i <= 52; i++) s = ok(s.apply({ message: `m${i}` }, T1)).session;
    expect(s.messages.length).toBe(50);
    expect(s.messages[0]).toMatchObject({ id: 3, body: 'm3' });
    expect(s.messages.at(-1)).toMatchObject({ id: 52, body: 'm52' });
  });

  it('message だけでは、「別の案」の依頼は済まない', () => {
    const s0 = open(compareSurvey());
    const asked = ok(s0.requestMore({ question: 'ui', count: 1, prompt: '' }, sheetOf(s0, {}), T1)).session;
    expect(errorsOf(asked.apply({ round: 1, message: 'すみません' }, T2))).toEqual([
      { kind: 'more-needs-reply', round: 1 },
    ]);
    const declined = ok(asked.apply({ round: 1, declineMore: '作れません', message: 'すみません' }, T2));
    expect(declined.session.messages.length).toBe(1);
  });
});

describe('ハッシュは、埋め込み前の定義（source）から求める（オフラインの build と同じ値）', () => {
  const DATA = '![図](data:image/png;base64,AAAA)';
  const PATH = '![図](img/a.png)';
  const base = (description: string) => demoSurvey({ description });
  const openWith = () => {
    const r = Session.open({ raw: base(DATA), source: base(PATH), baseDir: '/work', now: T0 });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    return r.value;
  };

  it('画像を埋め込んだ定義でも、ハッシュは、埋め込み前の定義のもの。回答ファイルの hash も、同じ', () => {
    const s = openWith();
    expect(s.hash).toBe(hashSurvey(base(PATH)));
    expect(s.hash).not.toBe(hashSurvey(base(DATA)));
    expect(s.raw.description).toBe(DATA);
    const sent = ok(s.submit(sheetOf(s, someAnswers()), T1));
    expect(sent.round.doc.survey.hash).toBe(hashSurvey(base(PATH)));
    // source を省くと、raw が、埋め込み前の定義
    expect(open(base(DATA)).hash).toBe(hashSurvey(base(DATA)));
  });

  it('apply で足した節・案も、埋め込み前の形（original）を、埋め込み前の定義に足して、ハッシュを求め直す', () => {
    const embeddedSection = { title: '図', questions: [{ id: 'fig', type: 'text', title: '図', description: DATA }] };
    const originalSection = { title: '図', questions: [{ id: 'fig', type: 'text', title: '図', description: PATH }] };
    const s = openWith();
    const r = ok(s.apply({ append: [embeddedSection], original: { append: [originalSection] } }, T1)).session;
    expect(JSON.stringify(r.raw)).toContain('base64');
    expect(JSON.stringify(r.source)).not.toContain('base64');
    const expected = {
      ...base(PATH),
      sections: [...(base(PATH).sections as unknown[]), { ...originalSection, round: 2 }],
    };
    expect(r.hash).toBe(hashSurvey(expected));
    expect(r.hash).not.toBe(s.hash);
    // original がなければ、埋め込み後の形を、足す
    const plain = ok(s.apply({ append: [embeddedSection] }, T1)).session;
    expect(JSON.stringify(plain.source)).toContain('base64');

    const c = open(compareSurvey());
    const withImage = (src: string) => designOption('c', { preview: [{ type: 'image', src }] });
    const added = ok(
      c.apply(
        {
          addOptions: [{ question: 'ui', options: [withImage('data:image/png;base64,AAAA')] }],
          original: { addOptions: [{ question: 'ui', options: [withImage('img/c.png')] }] },
        },
        T1,
      ),
    ).session;
    expect(JSON.stringify(added.source)).toContain('img/c.png');
    expect(JSON.stringify(added.source)).not.toContain('base64');
    expect(JSON.stringify(added.raw)).toContain('base64');
    const expectedCompare = compareSurvey();
    sectionAt(expectedCompare, 0).questions[0] = {
      ...(sectionAt(expectedCompare, 0).questions[0] ?? {}),
      options: [designOption('a'), designOption('b'), withImage('img/c.png')],
    };
    expect(added.hash).toBe(hashSurvey(expectedCompare));
  });
});

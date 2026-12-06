import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuestionId } from '../../src/shared';
import { asSurveyHash } from '../../src/shared';
import type { ServerMeta, ServerSnapshot } from '../../src/web/features/session/api';
import { createMemoryPreferenceStore } from '../../src/web/persistence/ui-preferences';
import { editable } from '../../src/web/store/derive';
import { createHarness, fakeSessionApi, SAMPLE, surveyOf } from './support';

const id = (s: string) => s as QuestionId;
const meta = (over: Partial<ServerMeta> = {}): ServerMeta => ({
  closed: false,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: null,
  ...over,
});
const sample = () => surveyOf(SAMPLE);

describe('回答の操作', () => {
  it('値を入れると、回答済みになり、選び直すと「わからない」は外れる', () => {
    const { store } = createHarness(sample());
    const s = store.getState();
    s.togglePass(id('tool'), 'unknown');
    expect(store.getState().sheet.answers.tool?.pass).toBe('unknown');
    store.getState().setValue(id('tool'), 'excel');
    expect(store.getState().sheet.answers.tool).toEqual({ value: 'excel' });
    expect(store.getState().progress.answered).toBe(1);
  });

  it('同じ「わからない」を、もう一度押すと外れる', () => {
    const { store } = createHarness(sample());
    store.getState().togglePass(id('tool'), 'declined');
    store.getState().togglePass(id('tool'), 'declined');
    expect(store.getState().sheet.answers.tool).toBeUndefined();
  });

  it('「その他」を外すと、自由記述も消える', () => {
    const { store } = createHarness(sample());
    store.getState().setValue(id('tool'), 'other');
    store.getState().setOther(id('tool'), '社内ツール');
    expect(store.getState().sheet.answers.tool).toEqual({ value: 'other', other: '社内ツール' });
    store.getState().setValue(id('tool'), 'excel');
    expect(store.getState().sheet.answers.tool).toEqual({ value: 'excel' });
  });

  it('答えによって、質問が現れ、番号が振り直される', () => {
    const { store } = createHarness(sample());
    expect(store.getState().visible.why).toBe(false);
    expect(store.getState().numbers.order).toBe(4);
    store.getState().setValue(id('tool'), 'paper');
    expect(store.getState().visible.why).toBe(true);
    expect(store.getState().numbers.order).toBe(5);
  });
});

describe('「次へ」の検査と流れ', () => {
  it('必須が未回答なら、進まず、理由と合図を出す', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    expect(store.getState().screen).toBe('page');
    expect(store.getState().next()).toBe(false);
    expect(store.getState().errors.tool).toBe('答えてください');
    expect(store.getState().focus.target).toEqual({ kind: 'control', id: 'tool' });
    expect(store.getState().screen).toBe('page');
  });

  it('必須を答えれば、警告が消えて、次のページへ進む', () => {
    vi.useFakeTimers();
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().next();
    store.getState().setValue(id('tool'), 'excel');
    expect(store.getState().errors).toEqual({});
    vi.advanceTimersByTime(400); // 選ぶと、自動で次へ
    expect(store.getState().cur).toBe('pain');
    vi.useRealTimers();
  });

  it('必須の質問が途中（「その他」の内容が空）のままなら、進まない', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().setValue(id('tool'), 'other');
    expect(store.getState().next()).toBe(false);
    expect(store.getState().errors.tool).toContain('その他');
  });

  it('任意の質問が途中のままなら、知らせて、進む', () => {
    const { store } = createHarness(sample());
    store.getState().jumpTo(id('order'));
    store.getState().setValue(id('order'), ['x']); // 上位 2 個のうち、1 個だけ
    expect(store.getState().next()).toBe(true);
    expect(store.getState().toast?.message).toMatch(/^Q4 は、途中のまま進みました/);
    expect(store.getState().cur).toBe('wish');
  });

  it('最後のページの「次へ」で確認画面へ。必須が済めば、完了できる', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().setValue(id('tool'), 'excel');
    for (let i = 0; i < 10 && store.getState().screen === 'page'; i++) store.getState().next();
    expect(store.getState().screen).toBe('review');
    store.getState().finish();
    expect(store.getState().screen).toBe('done');
    expect(store.getState().sheet.finished).toBe(true);
  });

  it('必須が未回答の間は、完了できない', () => {
    const { store } = createHarness(sample());
    store.getState().goToReview();
    store.getState().finish();
    expect(store.getState().screen).toBe('review');
    expect(store.getState().missing.map((q) => q.id)).toEqual(['tool']);
  });

  it('「回答を見直す」で、完了を取り消して確認画面へ戻る', () => {
    const { store } = createHarness(sample());
    store.getState().setValue(id('tool'), 'excel');
    store.getState().finish();
    store.getState().reopen();
    expect(store.getState().sheet.finished).toBe(false);
    expect(store.getState().screen).toBe('review');
  });
});

describe('自動で次へ', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('1 問ずつの画面で、単一選択・段階を選ぶと、350ms 後に次へ', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().setValue(id('tool'), 'excel');
    vi.advanceTimersByTime(349);
    expect(store.getState().cur).toBe('tool');
    vi.advanceTimersByTime(2);
    expect(store.getState().cur).toBe('pain');
  });

  it('複数選択・「その他」の入力が途中・補足を開いているときは、進まない', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().setValue(id('tool'), 'other');
    vi.advanceTimersByTime(1000);
    expect(store.getState().cur).toBe('tool');
    store.getState().setOther(id('tool'), 'x');
    store.getState().toggleComment(id('tool'));
    store.getState().setValue(id('tool'), 'paper');
    vi.advanceTimersByTime(1000);
    expect(store.getState().cur).toBe('tool');
  });

  it('確認画面から直しに来たときは、自動で進まない（確認に戻るだけ）', () => {
    const { store } = createHarness(sample());
    store.getState().editQuestion(id('tool'));
    store.getState().setValue(id('tool'), 'paper');
    vi.advanceTimersByTime(1000);
    expect(store.getState().screen).toBe('page');
    expect(store.getState().fromReview).toBe(true);
    store.getState().next();
    expect(store.getState().screen).toBe('review');
  });

  it('直後に別の選択をすると、最後の選択から数え直す', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().setValue(id('tool'), 'excel');
    vi.advanceTimersByTime(300);
    store.getState().setValue(id('tool'), 'paper');
    vi.advanceTimersByTime(300);
    expect(store.getState().cur).toBe('tool');
    vi.advanceTimersByTime(100);
    expect(store.getState().cur).toBe('pain');
  });
});

describe('質問の一覧からの移動', () => {
  it('1 問ずつの画面：その質問のページへ飛び、必須の検査はしない', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().jumpTo(id('order'));
    expect(store.getState().cur).toBe('order');
    expect(store.getState().screen).toBe('page');
    expect(store.getState().fromReview).toBe(false);
    expect(store.getState().errors).toEqual({});
    expect(store.getState().focus.target).toEqual({ kind: 'top' });
  });

  it('確認画面から飛ぶと、直したあとに確認へ戻れる', () => {
    const { store } = createHarness(sample());
    store.getState().goToReview();
    store.getState().jumpTo(id('wish'));
    expect(store.getState().fromReview).toBe(true);
    expect(store.getState().cur).toBe('wish');
  });

  it('節ごとの画面：その節のページへ移り、質問へスクロール・フォーカスする', () => {
    const { store } = createHarness(surveyOf({ ...SAMPLE, layout: 'section' }));
    store.getState().start();
    store.getState().jumpTo(id('wish'));
    expect(store.getState().pages[1]?.questionIds).toContain('wish');
    expect(store.getState().cur).toBe('wish');
    expect(store.getState().focus.target).toEqual({ kind: 'question', id: 'wish' });
  });

  it('条件で隠れた質問へは、飛ばない', () => {
    const { store } = createHarness(sample());
    store.getState().jumpTo(id('why'));
    expect(store.getState().screen).toBe('intro');
  });

  it('導入から飛ぶと、始めたことになる', () => {
    const { store } = createHarness(sample());
    store.getState().jumpTo(id('pain'));
    expect(store.getState().started).toBe(true);
    expect(store.getState().sheet.startedAt).not.toBeNull();
  });
});

describe('読み込み・やり直し・復元', () => {
  it('読み込んだ回答に置き換わり、確認画面になる', () => {
    const { store } = createHarness(sample());
    store.getState().setValue(id('tool'), 'excel');
    const { sheet } = createHarness(sample(), { prefill: null }).store.getState();
    store.getState().importSheet({ ...sheet, answers: { pain: { value: ['a'] } } });
    expect(Object.keys(store.getState().sheet.answers)).toEqual(['pain']);
    expect(store.getState().screen).toBe('review');
    expect(store.getState().started).toBe(true);
    expect(store.getState().toast?.message).toContain('読み込みました');
  });

  it('最初からやり直すと、回答も進み具合も消える', () => {
    const { store } = createHarness(sample());
    store.getState().start();
    store.getState().setValue(id('tool'), 'excel');
    store.getState().reset();
    expect(store.getState().sheet.answers).toEqual({});
    expect(store.getState().started).toBe(false);
    expect(store.getState().screen).toBe('intro');
  });

  it('保存した回答は、続きから使う。定義が変わっていれば、合うものだけを引き継ぐ', () => {
    const survey = sample();
    const saved = {
      hash: 'old',
      sheet: {
        answers: { tool: { value: 'excel' }, pain: { value: ['zzz'] } },
        respondent: '',
        startedAt: null,
        updatedAt: null,
        finished: false,
      },
      last: 'pain',
      started: true,
    };
    const { store } = createHarness(survey, { saved });
    expect(store.getState().sheet.answers).toEqual({ tool: { value: 'excel' } });
    expect(store.getState().toast?.message).toContain('更新された');
    expect(store.getState().cur).toBe('pain');
    expect(store.getState().started).toBe(true);
  });

  it('同じ定義の保存は、そのまま使う。prefill は、保存がないときだけ', () => {
    const survey = sample();
    const sheet = {
      answers: { tool: { value: 'paper' } },
      respondent: '',
      startedAt: null,
      updatedAt: null,
      finished: false,
    };
    const prefill = { ...sheet, answers: { tool: { value: 'excel' } } };
    const withSaved = createHarness(survey, {
      hash: asSurveyHash('h1'),
      saved: { hash: 'h1', sheet, last: null, started: false },
      prefill,
    }).store;
    expect(withSaved.getState().sheet.answers.tool?.value).toBe('paper');
    expect(withSaved.getState().toast).toBeNull();
    const withoutSaved = createHarness(survey, { prefill }).store;
    expect(withoutSaved.getState().sheet.answers.tool?.value).toBe('excel');
  });

  it('左の一覧の開閉は、設定に覚える', () => {
    const preferences = createMemoryPreferenceStore();
    const { store } = createHarness(sample(), { preferences });
    expect(store.getState().outlineOpen).toBe(true);
    store.getState().toggleSidebar();
    expect(preferences.load().outlineOpen).toBe(false);
    expect(createHarness(sample(), { preferences }).store.getState().outlineOpen).toBe(false);
  });
});

describe('AI モード：送る', () => {
  type Store = ReturnType<typeof createHarness>['store'];
  const answered = (store: Store) => {
    store.getState().setValue(id('tool'), 'excel');
    store.getState().goToReview();
  };

  it('未送信は、最後に送った回答から変わった質問。送ると 0 になり、直すとまた数える', async () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    expect(store.getState().unsent).toHaveLength(0);
    store.getState().setValue(id('tool'), 'excel');
    store.getState().setValue(id('load'), 3);
    expect(store.getState().unsent.map((q) => q.id)).toEqual(['tool', 'load']);
    await store.getState().submit();
    expect(store.getState().unsent).toHaveLength(0);
    store.getState().setValue(id('load'), 4);
    expect(store.getState().unsent.map((q) => q.id)).toEqual(['load']);
    store.getState().setValue(id('load'), 3); // 送った回答に戻せば、未送信ではない
    expect(store.getState().unsent).toHaveLength(0);
  });

  it('途中までも送れる：必須が未回答でも、回答の途中のページからでも。完了ではない', async () => {
    const api = fakeSessionApi();
    const { store } = createHarness(sample(), { api });
    store.getState().start();
    store.getState().jumpTo(id('order'));
    store.getState().setValue(id('order'), ['x', 'y']); // 必須の「tool」は、未回答のまま
    expect(store.getState().missing.map((q) => q.id)).toEqual(['tool']);
    await store.getState().submit();
    expect(api.submit).toHaveBeenCalledWith(
      expect.objectContaining({ finished: false, answers: { order: { value: ['x', 'y'] } } }),
    );
    expect(store.getState().screen).toBe('wait');
    expect(store.getState().link?.waiting).toBe(true);
  });

  it('必須が済んでいる送信は、完了として送る', async () => {
    const api = fakeSessionApi();
    const { store } = createHarness(sample(), { api });
    answered(store);
    await store.getState().submit();
    expect(api.submit).toHaveBeenCalledWith(
      expect.objectContaining({ finished: true, answers: { tool: { value: 'excel' } } }),
    );
  });

  it('送る内容（未送信の質問）がなければ、送らない', async () => {
    const api = fakeSessionApi();
    const { store } = createHarness(sample(), { api });
    await store.getState().submit();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('送れなかったときは、理由を出して、元の画面に残る（回答も、未送信のまま）', async () => {
    const api = fakeSessionApi({
      submit: vi.fn(async () => ({ ok: false as const, errors: [{ kind: 'network' as const }] })),
    });
    const { store } = createHarness(sample(), { api });
    answered(store);
    await store.getState().submit();
    expect(store.getState().screen).toBe('review');
    expect(store.getState().link?.submitError).toContain('送れませんでした');
    expect(store.getState().link?.reachable).toBe(false);
    expect(store.getState().sheet.finished).toBe(false);
    expect(store.getState().sheet.answers.tool?.value).toBe('excel');
    expect(store.getState().unsent.map((q) => q.id)).toEqual(['tool']);
  });

  it('返事待ちの間も、直せて、直した分は、また送れる', async () => {
    const api = fakeSessionApi();
    const { store } = createHarness(sample(), { api });
    answered(store);
    await store.getState().submit();
    store.getState().jumpTo(id('tool'));
    expect(store.getState().screen).toBe('page');
    expect(store.getState().fromReview).toBe(true);
    store.getState().setValue(id('tool'), 'paper');
    expect(store.getState().unsent.map((q) => q.id)).toEqual(['tool']);
    await store.getState().submit();
    expect(api.submit).toHaveBeenCalledTimes(2);
  });
});

describe('AI モード：届く', () => {
  type Store = ReturnType<typeof createHarness>['store'];
  const withDeep = () =>
    surveyOf({
      ...SAMPLE,
      sections: [
        ...SAMPLE.sections,
        {
          title: '深掘り',
          round: 2,
          description: 'AI からの質問です',
          questions: [
            { id: 'deep', type: 'text', title: 'もう少し教えてください' },
            { id: 'deep2', type: 'text', title: 'もう 1 つ' },
          ],
        },
      ],
    });
  const waitingStore = async (): Promise<Store> => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().setValue(id('tool'), 'excel');
    await store.getState().submit();
    return store;
  };

  it('返事を待っていた（待機画面）：新しい節の最初の質問へ進み、知らせる', async () => {
    const store = await waitingStore();
    store.getState().receiveSurvey({ survey: withDeep(), hash: asSurveyHash('h2'), meta: meta({ round: 2 }) });
    expect(store.getState().screen).toBe('page');
    expect(store.getState().cur).toBe('deep');
    expect(store.getState().link?.waiting).toBe(false);
    expect(store.getState().toast?.message).toBe('AI から新しい質問が届きました（2 問）');
    expect(store.getState().hash).toBe('h2');
  });

  it('返事を待っていた：開いた質問は「新着」でなくなり、残りは「新着」のまま', async () => {
    const store = await waitingStore();
    store.getState().receiveSurvey({ survey: withDeep(), hash: null, meta: meta() });
    expect([...store.getState().fresh]).toEqual(['deep2']); // question layout：deep が開かれた
  });

  it('回答の途中（待っていない）：勝手にページを移さず、知らせて、「新着」の印を付ける', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().start();
    store.getState().setValue(id('tool'), 'excel');
    const before = { screen: store.getState().screen, cur: store.getState().cur };
    store.getState().receiveSurvey({ survey: withDeep(), hash: null, meta: meta() });
    expect({ screen: store.getState().screen, cur: store.getState().cur }).toEqual(before);
    expect(store.getState().toast?.message).toBe('AI から新しい質問が届きました（2 問）');
    expect([...store.getState().fresh].sort()).toEqual(['deep', 'deep2']);
    expect(store.getState().survey.questions.map((q) => q.id)).toContain('deep');
  });

  it('「新着」は、その質問を開くまで。開くと消える', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().start();
    store.getState().receiveSurvey({ survey: withDeep(), hash: null, meta: meta() });
    store.getState().jumpTo(id('deep'));
    expect([...store.getState().fresh]).toEqual(['deep2']);
    store.getState().jumpTo(id('deep2'));
    expect(store.getState().fresh.size).toBe(0);
  });

  it('確認画面を見ているときも、勝手に移らない（待機画面ではないので）', async () => {
    const store = await waitingStore();
    store.getState().goToReview();
    store.getState().receiveSurvey({ survey: withDeep(), hash: null, meta: meta() });
    expect(store.getState().screen).toBe('review');
    expect(store.getState().link?.waiting).toBe(false);
  });

  it('メッセージだけの返事（定義は同じ）：待機画面なら、確認画面へ。メッセージを持つ', async () => {
    const store = await waitingStore();
    const messages = [{ id: 'm1', round: 1, at: '2026-12-02T01:00:00Z', body: '**ここまでで十分**です' }];
    store.getState().receiveSurvey({ survey: sample(), hash: null, meta: meta({ messages }) });
    expect(store.getState().screen).toBe('review');
    expect(store.getState().messages).toEqual(messages);
    expect(store.getState().fresh.size).toBe(0);
  });

  it('メッセージだけの返事：回答の途中なら、移らず、メッセージが届いたと知らせる。開いて読むと、既読になる', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().start();
    const messages = [{ id: 'm1', round: 1, at: '2026-12-02T01:00:00Z', body: '追加の質問は、ありません' }];
    store.getState().receiveSurvey({ survey: sample(), hash: null, meta: meta({ messages }) });
    expect(store.getState().screen).toBe('page');
    expect(store.getState().toast?.message).toBe('AI からメッセージが届きました（右上のベルから読めます）');
    expect(store.getState().dismissedMessage).toBeNull();
    store.getState().openConversation();
    expect(store.getState().overlay).toMatchObject({ kind: 'conversation', unread: ['m1'] });
    expect(store.getState().dismissedMessage).toBe('m1');
  });

  it('まだ待っているとき（別の送信が残っている）：メッセージだけなら、待機画面のまま', async () => {
    const store = await waitingStore();
    store.getState().receiveSurvey({
      survey: sample(),
      hash: null,
      meta: meta({ waiting: true, messages: [{ id: 'm1', round: 1, at: '', body: 'x' }] }),
    });
    expect(store.getState().screen).toBe('wait');
  });

  it('読んだメッセージは、次の起動でも、既読のまま', () => {
    const preferences = createMemoryPreferenceStore();
    const a = createHarness(sample(), { api: fakeSessionApi(), preferences }).store;
    a.getState().receiveSurvey({
      survey: sample(),
      hash: null,
      meta: meta({ messages: [{ id: 'm1', round: 1, at: '', body: 'x' }] }),
    });
    a.getState().openConversation();
    expect(createHarness(sample(), { api: fakeSessionApi(), preferences }).store.getState().dismissedMessage).toBe(
      'm1',
    );
  });

  it('終了が届くと、完了画面になる', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().receiveClosed('ありがとうございました');
    expect(store.getState().screen).toBe('done');
    expect(store.getState().link).toMatchObject({ closed: true, closeMessage: 'ありがとうございました' });
  });

  it('終了したあとは、見るだけ：回答は直せず、「はじめに」「はじめる」は完了画面へ、質問への移動は確認画面の行へ', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().setValue(id('tool'), 'excel');
    store.getState().receiveClosed('終わりました');
    expect(editable(store.getState())).toBe(false);

    store.getState().setValue(id('tool'), 'paper');
    store.getState().togglePass(id('load'), 'unknown');
    store.getState().patchAnswer(id('tool'), { comment: 'x' });
    expect(store.getState().sheet.answers).toEqual({ tool: { value: 'excel' } });

    store.getState().goToIntro();
    expect(store.getState().screen).toBe('done');
    store.getState().start();
    expect(store.getState().screen).toBe('done');
    store.getState().jumpTo(id('load'));
    expect(store.getState().screen).toBe('review');
    expect(store.getState().focus.target).toEqual({ kind: 'question', id: 'load' });
    store.getState().back();
    expect(store.getState().screen).toBe('done');
  });

  it('終了したセッションを開き直しても、サーバーの回答を取り込んで、完了画面（回答は見られる）', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().adoptServerSnapshot({
      survey: sample(),
      hash: null,
      sheet: {
        answers: { tool: { value: 'paper' } },
        respondent: '',
        startedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: null,
        finished: false,
      },
      meta: meta({ closed: true, closeMessage: '終わりました' }),
    });
    expect(store.getState().screen).toBe('done');
    expect(store.getState().sheet.answers.tool?.value).toBe('paper');
    expect(store.getState().progress.answered).toBe(1);
    expect(store.getState().link).toMatchObject({ closed: true, closeMessage: '終わりました' });
  });

  it('「別の案を見たい」：依頼中は pendingMore。送れなければ、外して、失敗を返す（知らせるのは、呼び出し側）', async () => {
    const ok = fakeSessionApi();
    const a = createHarness(sample(), { api: ok }).store;
    const sending = a.getState().requestMore(id('tool'), 2, 'もっと');
    expect(a.getState().link?.pendingMore).toEqual({ question: 'tool', count: 2 });
    expect(await sending).toEqual({ ok: true, value: true });
    expect(a.getState().link?.pendingMore).toEqual({ question: 'tool', count: 2 }); // 返事（SSE）が届くまで、待つ
    expect(ok.requestMore).toHaveBeenCalledWith(
      expect.objectContaining({ question: 'tool', count: 2, prompt: 'もっと' }),
    );

    const ng = fakeSessionApi({
      requestMore: vi.fn(async () => ({ ok: false as const, errors: [{ kind: 'http' as const, status: 500 }] })),
    });
    const b = createHarness(sample(), { api: ng }).store;
    expect(await b.getState().requestMore(id('tool'), 1, '')).toEqual({
      ok: false,
      errors: [{ kind: 'http', status: 500 }],
    });
    expect(b.getState().link?.pendingMore).toBeNull();
    expect(b.getState().link?.reachable).toBe(false);
  });
});

describe('AI モード：起動時の取り込み', () => {
  const snapshot = (over: Partial<ServerSnapshot> = {}): ServerSnapshot => ({
    survey: sample(),
    hash: asSurveyHash('h9'),
    sheet: {
      answers: { tool: { value: 'excel' } },
      respondent: '',
      startedAt: '2026-01-01T00:00:00Z',
      updatedAt: null,
      finished: true,
    },
    meta: meta({
      waiting: true,
      notice: '案を作れませんでした',
      messages: [{ id: 'm1', round: 1, at: '', body: 'こんにちは' }],
    }),
    ...over,
  });

  it('サーバーに回答があればそれを正とし、待機中なら待機画面。メッセージ・通知も受け取る', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().setValue(id('tool'), 'paper');
    store.getState().adoptServerSnapshot(snapshot());
    expect(store.getState().sheet.answers.tool?.value).toBe('excel');
    expect(store.getState().screen).toBe('wait');
    expect(store.getState().started).toBe(true);
    expect(store.getState().toast?.message).toBe('案を作れませんでした');
    expect(store.getState().messages[0]?.body).toBe('こんにちは');
  });

  it('送ったことがある（待機中・2 周目以降）のに、この端末に記録がなければ、サーバーの回答は「送った」とみなす', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().adoptServerSnapshot(snapshot());
    expect(store.getState().unsent).toHaveLength(0);
  });

  it('まだ 1 回も送っていないなら、サーバーに保存してあった回答は、未送信', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().adoptServerSnapshot(snapshot({ meta: meta() }));
    expect(store.getState().unsent.map((q) => q.id)).toEqual(['tool']);
    expect(store.getState().screen).toBe('intro');
  });

  it('この端末に「送った回答」の記録があれば、それを使う（リロードしても、未送信の数が変わらない）', () => {
    const sheet = {
      answers: { tool: { value: 'excel' }, load: { value: 3 } },
      respondent: '',
      startedAt: null,
      updatedAt: null,
      finished: false,
    };
    const { store } = createHarness(sample(), {
      api: fakeSessionApi(),
      saved: { hash: 'h1', sheet, last: null, started: true, sent: { tool: { value: 'excel' } } },
    });
    expect(store.getState().unsent.map((q) => q.id)).toEqual(['load']);
    store.getState().adoptServerSnapshot(snapshot({ sheet, meta: meta({ round: 2 }) }));
    expect(store.getState().unsent.map((q) => q.id)).toEqual(['load']);
  });

  it('サーバーに回答がなく、画面に回答があるときは、画面の回答を残す', () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().setValue(id('tool'), 'paper');
    store.getState().adoptServerSnapshot(
      snapshot({
        hash: null,
        sheet: { answers: {}, respondent: '', startedAt: null, updatedAt: null, finished: false },
        meta: meta(),
      }),
    );
    expect(store.getState().sheet.answers.tool?.value).toBe('paper');
    expect(store.getState().screen).toBe('intro');
  });

  it('切れていたあとの取りこぼし：終了・新しい質問・新しいメッセージを、取り込む', async () => {
    const { store } = createHarness(sample(), { api: fakeSessionApi() });
    store.getState().setValue(id('tool'), 'excel');
    await store.getState().submit();
    store.getState().resync({
      survey: sample(),
      hash: null,
      sheet: store.getState().sheet,
      meta: meta({ closed: true, closeMessage: '終わりました' }),
    });
    expect(store.getState().screen).toBe('done');

    const b = createHarness(sample(), { api: fakeSessionApi() }).store;
    b.getState().resync({
      survey: sample(),
      hash: null,
      sheet: b.getState().sheet,
      meta: meta({ messages: [{ id: 'm7', round: 1, at: '', body: '新しい' }] }),
    });
    expect(b.getState().messages[0]?.id).toBe('m7');
  });
});

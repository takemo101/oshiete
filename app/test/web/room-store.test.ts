// 共同回答のストア：ほかの人の更新の取り込み（触っていない質問はすぐ・触っている質問は上書きしない）・後勝ち・名前の記憶・参加者。
import { describe, expect, it, vi } from 'vitest';
import { type Answer, asSurveyHash, emptySheet, type QuestionId } from '../../src/shared';
import type { ServerMeta } from '../../src/web/features/session/api';
import type { RoomApi, RoomItem, RoomParticipant, RoomSnapshot } from '../../src/web/features/session/room-api';
import { createMemoryNameStore } from '../../src/web/persistence/participant-name';
import { editable, editorsLabel, participantCount, participantsOf } from '../../src/web/store/derive';
import { answersFromEntries, entriesOf } from '../../src/web/store/room-entries';
import { createHarness, SAMPLE, surveyOf } from './support';

const survey = surveyOf(SAMPLE);
const id = (s: string) => s as QuestionId;
const ME = 'me000000';
const OTHER = 'ot000000';

function entryOf(qid: string, answer: Answer) {
  const entry = entriesOf(survey, { ...emptySheet(), answers: { [qid]: answer } }, [qid]).get(qid);
  if (!entry) throw new Error(`entry がありません: ${qid}`);
  return entry;
}

const item = (qid: string, answer: Answer | null, rev: number, by = '田中', byPid = OTHER): RoomItem => ({
  qid: id(qid),
  entry: answer === null ? null : entryOf(qid, answer),
  by,
  byPid,
  at: '2026-12-06T00:00:00.000Z',
  rev,
});

const person = (pid: string, name: string, focus: string | null = null): RoomParticipant => ({
  pid,
  name,
  focus: focus === null ? null : id(focus),
  lastSeen: '2026-12-06T00:00:00.000Z',
});

const snapshot = (items: RoomItem[], over: Partial<RoomSnapshot> = {}): RoomSnapshot => ({
  rev: Math.max(0, ...items.map((i) => i.rev)),
  items,
  participants: [person(ME, '私')],
  startedAt: null,
  updatedAt: null,
  submittedAt: null,
  submittedBy: null,
  you: ME,
  ...over,
});

const meta = (over: Partial<ServerMeta> = {}): ServerMeta => ({
  closed: false,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: { deadline: null, submitted: false, submittedAt: null, expired: false },
  ...over,
});

function roomApi(): RoomApi {
  return {
    fetchRoom: vi.fn(),
    postOps: vi.fn(),
    postFocus: vi.fn(),
    submit: vi.fn(async () => ({ ok: true as const, value: true as const })),
    connect: vi.fn(() => ({ close() {} })),
  };
}

function setup(name: string | null = '私', items: RoomItem[] = []) {
  const names = createMemoryNameStore(name);
  const api = roomApi();
  const { store } = createHarness(survey, { host: { deadline: null }, collab: { api, names } });
  store.getState().adoptRoom({ survey, hash: asSurveyHash('h1'), room: snapshot(items), meta: meta() });
  return { store, names, api };
}

const answerOf = (store: ReturnType<typeof setup>['store'], qid: string) => store.getState().sheet.answers[qid];

describe('ほかの人の更新の取り込み', () => {
  it('触っていない質問は、すぐ、回答シートに入る。自分の「未送信」にはならない', () => {
    const { store } = setup();
    store.getState().receiveRoomChange({ rev: 1, items: [item('tool', { value: 'excel' }, 1)], participants: [] });
    expect(answerOf(store, 'tool')).toEqual({ value: 'excel' });
    expect(store.getState().room?.unsent.size).toBe(0);
  });

  it('同じ更新を、2 度取り込まない（古い rev は、無視）。自分の変更が戻ってきても、取り込まない', () => {
    const { store } = setup();
    store.getState().receiveRoomChange({ rev: 5, items: [item('tool', { value: 'excel' }, 5)], participants: [] });
    store.getState().setValue(id('tool'), 'paper'); // 自分が直した
    store.getState().settleOps(new Map([[id('tool'), answerOf(store, 'tool')]]), { rev: 6, settled: [id('tool')] });
    // 遅れて届いた古い更新・自分の更新の戻り
    store.getState().receiveRoomChange({ rev: 4, items: [item('tool', { value: 'excel' }, 4)], participants: [] });
    store
      .getState()
      .receiveRoomChange({ rev: 6, items: [item('tool', { value: 'paper' }, 6, '私', ME)], participants: [] });
    expect(answerOf(store, 'tool')).toEqual({ value: 'paper' });
    expect(store.getState().room?.pending).toEqual({});
  });

  it('テキスト欄に入力中の質問は、上書きしない。「◯◯さんが更新しました」を持ち、「反映する」で入る', () => {
    const { store } = setup();
    store.getState().setValue(id('wish'), '自分の途中');
    store.getState().settleOps(new Map([[id('wish'), answerOf(store, 'wish')]]), { rev: 1, settled: [id('wish')] });
    store.getState().focusQuestion(id('wish'), true);
    store.getState().receiveRoomChange({ rev: 2, items: [item('wish', { value: '田中の内容' }, 2)], participants: [] });
    expect(answerOf(store, 'wish')).toEqual({ value: '自分の途中' });
    expect(store.getState().room?.pending.wish).toMatchObject({ by: '田中', rev: 2, answer: { value: '田中の内容' } });

    store.getState().acceptRemote(id('wish'));
    expect(answerOf(store, 'wish')).toEqual({ value: '田中の内容' });
    expect(store.getState().room?.pending).toEqual({});
  });

  it('入力をやめた（フォーカスが外れた）ら、持っていた更新が入る。ほかの質問の更新は、その間も入る', () => {
    const { store } = setup();
    store.getState().focusQuestion(id('wish'), true);
    store.getState().receiveRoomChange({
      rev: 1,
      items: [item('wish', { value: '田中' }, 1), item('tool', { value: 'paper' }, 1)],
      participants: [],
    });
    expect(answerOf(store, 'wish')).toBeUndefined();
    expect(answerOf(store, 'tool')).toEqual({ value: 'paper' });
    store.getState().blurQuestion(id('wish'));
    expect(answerOf(store, 'wish')).toEqual({ value: '田中' });
    expect(store.getState().room?.pending).toEqual({});
  });

  it('まだ送っていない自分の変更がある質問も、上書きしない。送り終えて（自分が後）なら、自分が勝つ', () => {
    const { store } = setup();
    store.getState().setValue(id('tool'), 'excel'); // 未送信
    const mine = answerOf(store, 'tool');
    store.getState().receiveRoomChange({ rev: 3, items: [item('tool', { value: 'paper' }, 3)], participants: [] });
    expect(answerOf(store, 'tool')).toEqual({ value: 'excel' });
    expect(store.getState().room?.pending.tool?.rev).toBe(3);

    // 自分の変更が rev 4 で受け付けられた：相手の更新（rev 3）は、上書きされた
    store.getState().settleOps(new Map([[id('tool'), mine]]), { rev: 4, settled: [id('tool')] });
    expect(store.getState().room?.pending).toEqual({});
    expect(store.getState().room?.unsent.size).toBe(0);
    expect(answerOf(store, 'tool')).toEqual({ value: 'excel' });
  });

  it('自分の変更より、あとの更新（rev が大きい）は、失わない：送り終えたら、取り込む', () => {
    const { store } = setup();
    store.getState().setValue(id('tool'), 'excel');
    const mine = answerOf(store, 'tool');
    store.getState().receiveRoomChange({ rev: 9, items: [item('tool', { value: 'paper' }, 9)], participants: [] });
    store.getState().settleOps(new Map([[id('tool'), mine]]), { rev: 7, settled: [id('tool')] });
    expect(answerOf(store, 'tool')).toEqual({ value: 'paper' });
  });

  it('送っている間に、さらに直した質問は、「未送信」のまま残る', () => {
    const { store } = setup();
    store.getState().setValue(id('tool'), 'excel');
    const sent = answerOf(store, 'tool');
    store.getState().setValue(id('tool'), 'paper');
    store.getState().settleOps(new Map([[id('tool'), sent]]), { rev: 1, settled: [id('tool')] });
    expect(store.getState().room?.unsent.has('tool')).toBe(true);
  });

  it('スナップショット（再接続）：部屋から消えた回答は消える。自分の未送信の変更は、守る', () => {
    const { store } = setup('私', [item('tool', { value: 'excel' }, 1), item('pain', { value: ['a'] }, 2)]);
    expect(answerOf(store, 'pain')).toEqual({ value: ['a'] });
    store.getState().setValue(id('load'), 4); // 未送信（部屋には、まだ、ない）
    store.getState().receiveRoomSnapshot(snapshot([item('tool', { value: 'paper' }, 5)], { rev: 6 }));
    expect(answerOf(store, 'tool')).toEqual({ value: 'paper' });
    expect(answerOf(store, 'pain')).toBeUndefined();
    expect(answerOf(store, 'load')).toEqual({ value: 4 });
  });

  it('定義にない質問・型が違う質問の更新は、捨てる（画面は壊れない）', () => {
    const { store } = setup();
    const wrongType = {
      ...item('tool', { value: 'excel' }, 1),
      entry: { ...entryOf('tool', { value: 'excel' }), type: 'text' },
    };
    store.getState().receiveRoomChange({ rev: 1, items: [wrongType], participants: [] });
    expect(answerOf(store, 'tool')).toBeUndefined();
  });

  it('回答（Answer）→ 送る形 → 回答に戻しても、同じ（種類ごと）', () => {
    const answers: Record<string, Answer> = {
      tool: { value: 'other', other: 'FAX' },
      pain: { value: ['a', 'c'], comment: '補足' },
      load: { value: 3 },
      order: { value: ['y', 'x'] },
      wish: { pass: 'declined' },
    };
    const entries = entriesOf(survey, { ...emptySheet(), answers }, Object.keys(answers));
    const back = answersFromEntries(
      survey,
      [...entries.values()].flatMap((e) => (e ? [e] : [])),
    );
    expect(Object.fromEntries(back.answers)).toEqual(answers);
  });
});

describe('名前', () => {
  it('決めた名前は、このブラウザに覚える。次に開くと、決めた名前から始まる。空は「匿名」', () => {
    const names = createMemoryNameStore();
    const first = createHarness(survey, { host: { deadline: null }, collab: { api: roomApi(), names } }).store;
    expect(first.getState().room?.name).toBeNull();
    first.getState().joinRoom('  田中\u0007太郎  ');
    expect(first.getState().room?.name).toBe('田中太郎');
    expect(names.load()).toBe('田中太郎');

    const second = createHarness(survey, { host: { deadline: null }, collab: { api: roomApi(), names } }).store;
    expect(second.getState().room?.name).toBe('田中太郎');

    second.getState().joinRoom('   ');
    expect(second.getState().room?.name).toBe('匿名');
    expect(names.load()).toBe(''); // 「決めた（空）」と覚える：次は、聞き直さない
    const third = createHarness(survey, { host: { deadline: null }, collab: { api: roomApi(), names } }).store;
    expect(third.getState().room?.name).toBe('匿名');
  });

  it('20 字までに切る（サーバーは、超えると断る）', () => {
    const { store } = setup(null);
    store.getState().joinRoom('あ'.repeat(30));
    expect(store.getState().room?.name).toBe('あ'.repeat(20));
  });

  it('名前を決める前に答えても、「匿名」で参加する（覚えない）', () => {
    const { store, names } = setup(null);
    store.getState().setValue(id('tool'), 'excel');
    expect(store.getState().room?.name).toBe('匿名');
    expect(names.load()).toBeNull();
  });
});

describe('参加者', () => {
  it('「いま n 人」に自分を含める（サーバーが、まだ、数えていなくても）。自分に印', () => {
    const { store } = setup('私');
    store.getState().receiveRoomPresence([person(OTHER, '田中')]);
    expect(participantCount(store.getState())).toBe(2);
    const people = participantsOf(store.getState().room ?? invalid());
    expect(people.map((p) => [p.name, p.me])).toEqual([
      ['私', true],
      ['田中', false],
    ]);
    store.getState().receiveRoomPresence([person(ME, '私'), person(OTHER, '田中')]);
    expect(participantCount(store.getState())).toBe(2);
  });

  it('「◯◯さんが編集中」：ほかの人だけ。自分が触っている質問には、出ない。3 人以上は「ほか n 人」', () => {
    const { store } = setup();
    store
      .getState()
      .receiveRoomPresence([
        person(ME, '私', 'tool'),
        person(OTHER, '田中', 'tool'),
        person('c0000000', '鈴木', 'tool'),
        person('d0000000', '佐藤', 'tool'),
        person('e0000000', '高橋', 'pain'),
      ]);
    expect(editorsLabel(store.getState(), id('tool'))).toBe('田中さん、鈴木さん ほか 1 人が編集中');
    expect(editorsLabel(store.getState(), id('pain'))).toBe('高橋さんが編集中');
    expect(editorsLabel(store.getState(), id('load'))).toBeNull();
  });
});

describe('提出・終了', () => {
  it('ほかの人の提出は、トーストで知らせる。自分の提出の知らせは、出さない', () => {
    const { store } = setup();
    store.getState().receiveRoomSubmitted({ by: '田中', byPid: OTHER, submittedAt: '2026-12-06T00:00:00.000Z' });
    expect(store.getState().toast?.message).toBe('田中さんが提出しました');
    store.getState().dismissToast(store.getState().toast?.id ?? 0);
    store.getState().receiveRoomSubmitted({ by: '私', byPid: ME, submittedAt: '2026-12-06T00:00:01.000Z' });
    expect(store.getState().toast).toBeNull();
    expect(store.getState().link?.host?.submitted).toBe(true);
  });

  it('「完了」：名前つきで提出する。終了の知らせ（closed）で、すぐ、読み取り専用', async () => {
    const { store, api } = setup('私');
    store.getState().setValue(id('tool'), 'excel');
    await store.getState().submitAnswers();
    expect(api.submit).toHaveBeenCalledWith('私');
    expect(store.getState().screen).toBe('done');

    store.getState().receiveClosed('終了しました');
    expect(editable(store.getState())).toBe(false);
    store.getState().setValue(id('tool'), 'paper'); // 読み取り専用：直せない
    expect(answerOf(store, 'tool')).toEqual({ value: 'excel' });
  });
});

function invalid(): never {
  throw new Error('共同回答のストアではありません');
}

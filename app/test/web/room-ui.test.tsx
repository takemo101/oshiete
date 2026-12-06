// @vitest-environment jsdom
// 共同回答の画面：名前を聞く・ヘッダーの「いま n 人」・「◯◯さんが編集中」・入力中の質問に届いた更新の「反映する」。
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, emptySheet, type QuestionId } from '../../src/shared';
import type { RoomApi, RoomItem, RoomSnapshot } from '../../src/web/features/session/room-api';
import { createMemoryNameStore } from '../../src/web/persistence/participant-name';
import { entriesOf } from '../../src/web/store/room-entries';
import { createHarness, installBrowserFakes, renderApp, SAMPLE, surveyOf } from './support';

const survey = surveyOf(SAMPLE);
const id = (s: string) => s as QuestionId;

const room: RoomSnapshot = {
  rev: 0,
  items: [],
  participants: [{ pid: 'me000000', name: '私', focus: null, lastSeen: '' }],
  startedAt: null,
  updatedAt: null,
  submittedAt: null,
  submittedBy: null,
  you: 'me000000',
};

const remoteTool: RoomItem = {
  qid: id('tool'),
  entry: entriesOf(survey, { ...emptySheet(), answers: { tool: { value: 'excel' } } }, ['tool']).get('tool') ?? null,
  by: '田中',
  byPid: 'ot000000',
  at: '',
  rev: 1,
};

function mountRoom(remembered: string | null = null, snapshotOver: Partial<RoomSnapshot> = {}) {
  const names = createMemoryNameStore(remembered);
  const api: RoomApi = {
    fetchRoom: vi.fn(),
    postOps: vi.fn(),
    postFocus: vi.fn(),
    submit: vi.fn(),
    connect: vi.fn(() => ({ close() {} })),
  };
  const { store } = createHarness(survey, { host: { deadline: null }, collab: { api, names } });
  store.getState().adoptRoom({
    survey,
    hash: asSurveyHash('h1'),
    room: { ...room, ...snapshotOver },
    meta: {
      closed: false,
      closeMessage: '',
      round: 1,
      waiting: false,
      pendingMore: null,
      notice: null,
      messages: [],
      host: { deadline: null, submitted: false, submittedAt: null, expired: false },
    },
  });
  renderApp(store);
  return { store, names };
}

beforeEach(() => installBrowserFakes());

describe('共同回答の画面', () => {
  it('入るとき、名前を 1 回聞く：「はじめる」で決まり、覚える。空のままなら「匿名」', async () => {
    const user = userEvent.setup();
    const { store, names } = mountRoom();
    await user.type(screen.getByLabelText('名前（任意・表示用です）'), '田中');
    await user.click(screen.getByRole('button', { name: 'はじめる' }));
    expect(store.getState().room?.name).toBe('田中');
    expect(names.load()).toBe('田中');
    expect(screen.queryByRole('button', { name: '最初からやり直す' })).toBeNull(); // 共有の回答：やり直しは、出さない
  });

  it('回答が 0 件の部屋は、「はじめる」。「途中まで」も出さない（部屋ができた時刻は、答え始めた印ではない）。1 件以上なら「続きから」', () => {
    const empty = mountRoom(null, { startedAt: '2026-12-06T00:00:00.000Z' });
    expect(screen.getByRole('button', { name: 'はじめる' })).toBeInTheDocument();
    expect(screen.queryByText(/途中まで答えています/)).toBeNull();
    expect(empty.store.getState().started).toBe(false);
    document.body.replaceChildren();

    const { store } = mountRoom('私', { startedAt: '2026-12-06T00:00:00.000Z' });
    act(() => store.getState().receiveRoomChange({ rev: 1, participants: [], items: [remoteTool] }));
    store.getState().goToIntro();
    expect(screen.getByRole('button', { name: /^続きから（1 \/ 5 問）/ })).toBeInTheDocument();
    expect(screen.getByText(/途中まで答えています/)).toBeInTheDocument();
  });

  it('覚えた名前が、入力欄に入っている', () => {
    mountRoom('鈴木');
    expect(screen.getByLabelText('名前（任意・表示用です）')).toHaveValue('鈴木');
  });

  it('ヘッダー：「共同回答中・いま n 人」。押すと、名前の一覧（自分に「あなた」）', async () => {
    const user = userEvent.setup();
    const { store } = mountRoom('私');
    act(() => {
      store.getState().receiveRoomPresence([
        { pid: 'me000000', name: '私', focus: null, lastSeen: '' },
        { pid: 'ot000000', name: '田中', focus: null, lastSeen: '' },
      ]);
    });
    const button = screen.getByRole('button', { name: '共同回答中・いま 2 人' });
    await user.click(button);
    const list = screen.getByRole('list', { name: '参加している人' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['私あなた', '田中']);
  });

  it('入力中の質問に更新が届いても、上書きしない：「反映する」で入る。触っていない質問は、すぐ変わる', async () => {
    const user = userEvent.setup();
    const { store } = mountRoom('私');
    await user.click(screen.getByRole('button', { name: 'はじめる' }));
    act(() => store.getState().jumpTo(id('wish')));
    const box = await screen.findByRole('textbox', { name: '要望' });
    await user.type(box, '自分の文');
    expect(store.getState().room?.typing).toBe(true);

    const entry = (qid: string, answer: object) =>
      entriesOf(survey, { ...emptySheet(), answers: { [qid]: answer } }, [qid]).get(qid) ?? null;
    act(() =>
      store.getState().receiveRoomChange({
        rev: 1,
        participants: [],
        items: [
          {
            qid: id('wish'),
            entry: entry('wish', { value: '田中の文' }),
            by: '田中',
            byPid: 'ot000000',
            at: '',
            rev: 1,
          },
          { qid: id('load'), entry: entry('load', { value: 4 }), by: '田中', byPid: 'ot000000', at: '', rev: 1 },
        ],
      }),
    );
    expect(box).toHaveValue('自分の文');
    expect(store.getState().sheet.answers.load).toEqual({ value: 4 }); // 触っていない質問は、すぐ
    expect(screen.getByText('田中さんが更新しました')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '反映する' }));
    expect(box).toHaveValue('田中の文');
    expect(screen.queryByText('田中さんが更新しました')).toBeNull();
  });

  it('ほかの人が触っている質問に、「◯◯さんが編集中」。自分が触っている質問には、出ない', () => {
    const { store } = mountRoom('私');
    act(() => store.getState().jumpTo(id('tool')));
    act(() => {
      store.getState().receiveRoomPresence([
        { pid: 'me000000', name: '私', focus: id('tool'), lastSeen: '' },
        { pid: 'ot000000', name: '田中', focus: id('tool'), lastSeen: '' },
      ]);
    });
    expect(screen.getByText('田中さんが編集中', { selector: '.tag' })).toBeInTheDocument();
    expect(screen.queryByText('私さんが編集中', { selector: '.tag' })).toBeNull();
  });
});

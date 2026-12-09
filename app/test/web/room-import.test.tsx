// @vitest-environment jsdom
// 共同回答での「回答ファイルを読み込む」：ファイルにある質問だけを、共有の回答に上書きする（質問ごとの操作として送る）。ない質問は、ほかの人の回答のまま。
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, buildAnswersDoc, emptySheet, type QuestionId, toAnswersFile } from '../../src/shared';
import { importAnswersFile } from '../../src/web/features/export/import-file';
import type { OpsRequest, RoomApi, RoomEvents, RoomItem, RoomSnapshot } from '../../src/web/features/session/room-api';
import { startRoomSync } from '../../src/web/features/session/room-sync';
import { createMemoryNameStore } from '../../src/web/persistence/participant-name';
import { entriesOf } from '../../src/web/store/room-entries';
import type { AppStore } from '../../src/web/store/state';
import { createHarness, installBrowserFakes, renderApp, SAMPLE, surveyOf } from './support';

const survey = surveyOf(SAMPLE);
const id = (s: string) => s as QuestionId;
const HASH = asSurveyHash('h1');

const remoteWish: RoomItem = {
  qid: id('wish'),
  entry:
    entriesOf(survey, { ...emptySheet(), answers: { wish: { value: '田中の要望' } } }, ['wish']).get('wish') ?? null,
  by: '田中',
  byPid: 'ot000000',
  at: '',
  rev: 1,
};
const room: RoomSnapshot = {
  rev: 1,
  items: [remoteWish],
  participants: [],
  startedAt: '2026-12-06T00:00:00.000Z',
  updatedAt: null,
  submittedAt: null,
  submittedBy: null,
  you: 'me000000',
};
const meta = (closed = false) => ({
  closed,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: { deadline: null, submitted: false, submittedAt: null, expired: false },
});

/** 回答ファイルの File（`text()` は、jsdom の読み込みを待たず、すぐ返す） */
function fileOf(answers: Record<string, { value: string | number }>, surveyId?: string): File {
  const source = { ...emptySheet(), answers };
  const doc = buildAnswersDoc(survey, source, { hash: 'h1' });
  const text = toAnswersFile(survey, surveyId ? { ...doc, survey: { ...doc.survey, id: surveyId } } : doc);
  return Object.assign(new File([text], 'a.answers.md'), { text: async () => text });
}

async function start(closed = false) {
  const posted: { qids: string[]; name: string }[] = [];
  let handlers: RoomEvents | undefined;
  const api: RoomApi = {
    fetchRoom: vi.fn(async () => ({ ok: true as const, value: { survey, hash: HASH, room, meta: meta(closed) } })),
    postOps: vi.fn(async (body: OpsRequest) => {
      posted.push({ qids: body.ops.map((o) => o.qid), name: body.name });
      return { ok: true as const, value: { rev: 2, settled: body.ops.map((o) => o.qid) } };
    }),
    postFocus: vi.fn(async () => ({ ok: true as const, value: true as const })),
    submit: vi.fn(async () => ({ ok: true as const, value: true as const })),
    connect: vi.fn((events: RoomEvents) => {
      handlers = events;
      return { close() {} };
    }),
  };
  const { store } = createHarness(survey, {
    host: { deadline: null },
    collab: { api, names: createMemoryNameStore('私') },
  });
  const stop = await startRoomSync(store, api);
  return { store, api, posted, stop, events: () => handlers };
}

/** 読み込みを始めて、確認のダイアログを返す（まだ、答えない） */
async function pickFile(store: AppStore, file: File) {
  const done = importAnswersFile(store, file);
  await vi.advanceTimersByTimeAsync(0);
  return { done, overlay: store.getState().overlay };
}

beforeEach(() => {
  vi.useFakeTimers();
  installBrowserFakes();
});
afterEach(() => vi.useRealTimers());

describe('共同回答：回答ファイルの読み込み', () => {
  it('確認：上書きされる質問の数を言う。「はい」で、ファイルにある質問だけが、ops として送られる（ない質問は、送られない・消えない）', async () => {
    const { store, posted, stop } = await start();
    const { done, overlay } = await pickFile(
      store,
      fileOf({ tool: { value: 'paper' }, load: { value: 4 } }, undefined),
    );
    expect(overlay).toMatchObject({
      kind: 'confirm',
      title: '回答ファイルを読み込みますか？',
      lines: [
        '共有の回答を、ファイルの内容で上書きします。いま、ほかの人も編集しています。上書きされる質問は 2 問です。',
      ],
    });
    act(() => store.getState().settleOverlay(true));
    await done;
    expect(store.getState().screen).toBe('review');
    expect(store.getState().sheet.answers.tool).toEqual({ value: 'paper' });
    expect(store.getState().sheet.answers.wish).toEqual({ value: '田中の要望' }); // ファイルにない質問は、そのまま
    expect(posted).toHaveLength(0); // 0.4 秒まとめる
    await vi.advanceTimersByTimeAsync(500);
    expect(posted.map((p) => p.qids)).toEqual([['tool'], ['load']]); // 質問ごとに、直した順
    expect(posted.flatMap((p) => p.qids)).not.toContain('wish');
    expect(posted.every((p) => p.name === '私')).toBe(true);
    expect(store.getState().room?.unsent.size).toBe(0); // 受け付けられた
    stop();
  });

  it('「いいえ」なら、何も変えず、何も送らない', async () => {
    const { store, posted, stop } = await start();
    const { done } = await pickFile(store, fileOf({ tool: { value: 'paper' } }));
    act(() => store.getState().settleOverlay(false));
    await done;
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getState().sheet.answers.tool).toBeUndefined();
    expect(posted).toHaveLength(0);
    stop();
  });

  it('別のアンケートのファイル・取り込めない回答：いまの取り込みと同じ文面で、確認に出す', async () => {
    const { store, stop } = await start();
    const { overlay } = await pickFile(store, fileOf({ tool: { value: 'paper' } }, 'other-survey'));
    expect(overlay).toMatchObject({ kind: 'confirm' });
    const lines = overlay?.kind === 'confirm' ? overlay.lines : [];
    expect(lines[0]).toBe(
      'この回答ファイルは、別のアンケート（other-survey）のものです。質問の id と型が同じものだけが、取り込まれます。',
    );
    expect(lines.at(-1)).toContain('上書きされる質問は 1 問です');
    act(() => store.getState().settleOverlay(false));
    stop();
  });

  it('取り込める回答が 1 つもないファイルは、上書きしない（理由を見せる）', async () => {
    const { store, posted, stop } = await start();
    const { done, overlay } = await pickFile(store, fileOf({ nothing: { value: 'x' } }));
    expect(overlay).toMatchObject({ kind: 'alert', title: '読み込めませんでした' });
    act(() => store.getState().settleOverlay());
    await done;
    await vi.advanceTimersByTimeAsync(1000);
    expect(posted).toHaveLength(0);
    stop();
  });

  it('参照のみ（closed）：回答は変わらず、送らない', async () => {
    const { store, posted, stop } = await start(true);
    act(() => store.getState().importIntoRoom(new Map([['tool', { value: 'paper' }]])));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getState().sheet.answers.tool).toBeUndefined();
    expect(posted).toHaveLength(0);
    stop();
  });
});

describe('導入画面のリンク', () => {
  it('共同回答で、直せるときは「回答ファイルを読み込む」を出す。参照のみでは、出さない', async () => {
    const { store, stop } = await start();
    renderApp(store);
    expect(screen.getByRole('button', { name: '回答ファイルを読み込む' })).toBeInTheDocument();
    act(() => store.getState().receiveClosed('終わりました'));
    act(() => store.setState({ screen: 'intro' }));
    expect(screen.queryByRole('button', { name: '回答ファイルを読み込む' })).toBeNull();
    stop();
  });
});

describe('メニューの「ファイルから読み込む」（共同回答）', () => {
  const menuItem = () => screen.queryByRole('menuitem', { name: 'ファイルから読み込む', hidden: true });

  it('質問の画面（導入でない）でも、メニューに出る。「最初からやり直す」は出ない。参照のみでは出ない', async () => {
    const { store, stop } = await start();
    renderApp(store);
    act(() => store.getState().start());
    expect(store.getState().screen).toBe('page');
    expect(screen.queryByRole('button', { name: '回答ファイルを読み込む' })).toBeNull(); // 導入画面ではない
    expect(menuItem()).not.toBeNull();
    expect(screen.queryByRole('menuitem', { name: '最初からやり直す', hidden: true })).toBeNull();
    act(() => store.getState().receiveClosed('終わりました'));
    expect(menuItem()).toBeNull();
    stop();
  });

  it('押すと、ファイルの選択になり、読み込みは、共有の回答の流れ（確認 → ファイルにある質問だけ ops）', async () => {
    const { store, posted, stop } = await start();
    renderApp(store);
    act(() => store.getState().start());
    const input = screen.getByTestId<HTMLInputElement>('answers-file');
    const clicked = vi.spyOn(input, 'click');
    act(() => menuItem()?.click());
    expect(clicked).toHaveBeenCalled();
    const { done, overlay } = await pickFile(store, fileOf({ load: { value: 5 } }));
    expect(overlay).toMatchObject({ kind: 'confirm' });
    expect(overlay?.kind === 'confirm' ? overlay.lines.at(-1) : '').toContain('上書きされる質問は 1 問です');
    act(() => store.getState().settleOverlay(true));
    await done;
    await vi.advanceTimersByTimeAsync(500);
    expect(posted.flatMap((p) => p.qids)).toEqual(['load']);
    expect(store.getState().room?.unsent.size).toBe(0);
    stop();
  });
});

// @vitest-environment jsdom
// 回答者の画面の「能力の表」：モード（オフライン・AI・配布・招待・共同回答）× 状態（導入・質問・確認・完了／待機・参照のみ・期限切れ）で、
// メニューの項目・導入の入口・ヘッダーが、仕様どおり出る（出るべきときに出て、出てはいけないときに出ない）。
// 仕様：docs/design.md（定義の書き出し＝全モード・参照のみでも／AI が終えたあと＝読むだけ／(B) 共同回答での読み込み＝参照のみでは出さない）。
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, emptySheet, type QuestionId } from '../../src/shared';
import type { RoomApi } from '../../src/web/features/session/room-api';
import { createMemoryNameStore } from '../../src/web/persistence/participant-name';
import { canSendToAi } from '../../src/web/store/derive';
import type { AppStore } from '../../src/web/store/state';
import { createHarness, fakeSessionApi, installBrowserFakes, renderApp, SAMPLE, surveyOf } from './support';

const survey = surveyOf(SAMPLE);
const id = (s: string) => s as QuestionId;

type Mode = 'offline' | 'ai' | 'distribute' | 'invite' | 'collaborate';
/** どの状態で見るか。`closed`＝参照のみ（AI が終えた・管理者が止めた）・`expired`＝期限切れ（ホスト型） */
type Phase = 'intro' | 'resumed' | 'page' | 'review' | 'done' | 'wait' | 'closed' | 'expired';

const PAST = '2020-01-01T00:00:00.000Z';
const roomMeta = {
  closed: false,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: { deadline: null, submitted: false, submittedAt: null, expired: false },
};

function createStore(mode: Mode, deadline: string | null = null, remembered: string | null = '私'): AppStore {
  switch (mode) {
    case 'offline':
      return createHarness(survey).store;
    case 'ai':
      return createHarness(survey, { api: fakeSessionApi() }).store;
    case 'distribute':
      return createHarness(survey, { api: fakeSessionApi(), host: { deadline } }).store;
    case 'invite':
      return createHarness(survey, {
        api: fakeSessionApi(),
        host: { deadline, respondent: { kind: 'invite', name: '山田 太郎' } },
      }).store;
    case 'collaborate': {
      const api: RoomApi = {
        fetchRoom: vi.fn(),
        postOps: vi.fn(),
        postFocus: vi.fn(),
        submit: vi.fn(async () => ({ ok: true as const, value: true as const })),
        connect: vi.fn(() => ({ close() {} })),
      };
      const { store } = createHarness(survey, {
        host: { deadline },
        collab: { api, names: createMemoryNameStore(remembered) },
      });
      store.getState().adoptRoom({
        survey,
        hash: asSurveyHash('h1'),
        room: {
          rev: 0,
          items: [],
          participants: [{ pid: 'me000000', name: '私', focus: null, lastSeen: '' }],
          startedAt: null,
          updatedAt: null,
          submittedAt: null,
          submittedBy: null,
          you: 'me000000',
        },
        meta: { ...roomMeta, host: { ...roomMeta.host, deadline } },
      });
      return store;
    }
  }
}

/** そのモードで、その状態にして、画面を描く */
async function boot(mode: Mode, phase: Phase) {
  const store = createStore(mode, phase === 'expired' ? PAST : null);
  const state = () => store.getState();
  if (phase !== 'intro') act(() => state().setValue(id('tool'), 'excel'));
  if (phase === 'intro') act(() => undefined);
  if (phase === 'page') act(() => state().start());
  if (phase === 'review') act(() => state().goToReview());
  if (phase === 'done') {
    if (mode === 'offline') act(() => state().finish());
    else await act(() => state().submitAnswers());
  }
  if (phase === 'wait') await act(() => state().submit());
  if (phase === 'closed' || phase === 'expired')
    act(() => state().receiveClosed(phase === 'closed' ? '終わりました' : ''));
  renderApp(store);
  return { store, user: userEvent.setup() };
}

const hasItem = (name: string) => screen.queryByRole('menuitem', { name, hidden: true }) !== null;
const header = () => within(screen.getByRole('banner'));

const MODES: readonly Mode[] = ['offline', 'ai', 'distribute', 'invite', 'collaborate'];
const isHostMode = (m: Mode) => m === 'distribute' || m === 'invite' || m === 'collaborate';
const isReadOnly = (p: Phase) => p === 'closed' || p === 'expired';
/** その状態を、そのモードで作れるか（AI は「完了」でなく、送って待つ。オフラインは、期限も参照のみもない） */
const reachable = (m: Mode, p: Phase): boolean => {
  if (p === 'wait') return m === 'ai';
  if (p === 'done') return m !== 'ai';
  if (p === 'expired') return isHostMode(m);
  if (p === 'closed') return m !== 'offline';
  return true;
};
const CASES = MODES.flatMap((mode) =>
  (['intro', 'page', 'review', 'done', 'wait', 'closed', 'expired'] as const)
    .filter((phase) => reachable(mode, phase))
    .map((phase) => [mode, phase] as const),
);

beforeEach(() => installBrowserFakes());

describe('メニューの項目（モード × 状態）', () => {
  it.each(CASES)('%s × %s', async (mode, phase) => {
    const { store } = await boot(mode, phase);
    const readOnly = isReadOnly(phase);
    expect(store.getState().screen).toBe(
      { intro: 'intro', page: 'page', review: 'review', done: 'done', wait: 'wait', closed: 'done', expired: 'done' }[
        phase
      ],
    );
    // 書き出し・回答の確認・定義の書き出しは、どのモード・どの状態でも
    expect(hasItem('途中保存して書き出す')).toBe(true);
    expect(hasItem('回答の確認')).toBe(true);
    expect(hasItem('アンケートの定義（.json）を書き出す')).toBe(true);
    // 読み込みは、直せるとき（共同回答も）。参照のみ・期限切れでは出ない
    expect(hasItem('ファイルから読み込む')).toBe(!readOnly);
    // AI からのメッセージは、AI モード（終えたあとも）
    expect(hasItem('AI からのメッセージ')).toBe(mode === 'ai');
    // やり直しは、直せるときだけ。共同回答（1 つの回答を、みんなで持つ）は、出さない
    expect(hasItem('最初からやり直す')).toBe(!readOnly && mode !== 'collaborate');
  });
});

describe('ヘッダー（モード × 状態）', () => {
  it.each(CASES)('%s × %s', async (mode, phase) => {
    await boot(mode, phase);
    const readOnly = isReadOnly(phase);
    const bell = header().queryByRole('button', { name: /^AI からのメッセージ/ });
    expect(bell !== null).toBe(mode === 'ai');
    expect(header().queryByRole('button', { name: /^AI に送る/ }) !== null).toBe(mode === 'ai' && !readOnly);
    expect(header().queryByRole('button', { name: /共同回答中・いま \d+ 人/ }) !== null).toBe(
      mode === 'collaborate' && !readOnly,
    );
    expect(header().queryByText('匿名で回答中') !== null).toBe(mode === 'distribute' && !readOnly);
    expect(header().queryByText('さんとして回答中') !== null).toBe(mode === 'invite' && !readOnly);
    expect(header().queryByText('参照のみ') !== null).toBe(isHostMode(mode) && readOnly);
    // 外観・メニュー・質問の一覧は、いつでも
    expect(header().getByRole('button', { name: 'メニュー' })).toBeInTheDocument();
    expect(header().getByRole('button', { name: '質問の一覧' })).toBeInTheDocument();
  });
});

describe('導入画面の入口（モード × 状態）', () => {
  const INTRO_PHASES = ['intro', 'resumed', 'closed', 'expired'] as const;
  const cases = MODES.flatMap((mode) =>
    INTRO_PHASES.filter((p) => reachable(mode, p === 'resumed' ? 'intro' : p)).map((p) => [mode, p] as const),
  );

  it.each(cases)('%s × %s', async (mode, phase) => {
    const { store } = await boot(mode, phase === 'resumed' ? 'intro' : phase);
    if (phase === 'resumed') {
      act(() => store.getState().setValue(id('tool'), 'excel'));
    }
    if (isReadOnly(phase)) act(() => store.setState({ screen: 'intro' })); // 通常は、完了画面へ戻される。入口の規則だけを見る
    const main = within(screen.getByRole('main'));
    const readOnly = isReadOnly(phase);
    const resumed = phase === 'resumed';
    // 読み込み：メニューと同じ規則（直せるとき）
    expect(main.queryByRole('button', { name: '回答ファイルを読み込む' }) !== null).toBe(!readOnly);
    // やり直し：メニューと同じ規則（直せるとき・共同回答は出さない）。途中まで答えているときだけ
    expect(main.queryByRole('button', { name: '最初からやり直す' }) !== null).toBe(
      resumed && !readOnly && mode !== 'collaborate',
    );
    // 名前の入力は、共同回答で、直せるときだけ
    expect(main.queryByRole('textbox') !== null).toBe(mode === 'collaborate' && !readOnly);
  });
});

describe('共同回答：入れた名前は、どの入口で導入を離れても、名前になる', () => {
  const NAME = '田中';
  /** 名前を決めていない（初めて入る）共同回答の導入に、名前を入れる */
  async function typeName() {
    const store = createStore('collaborate', null, null);
    renderApp(store);
    const user = userEvent.setup();
    await user.type(screen.getByRole('textbox', { name: /名前/ }), NAME);
    expect(store.getState().room?.name).toBeNull(); // まだ、決めていない
    return { store, user };
  }

  it('左の一覧から質問へ飛ぶ（「はじめる」を押さない）', async () => {
    const { store, user } = await typeName();
    await user.click(
      within(screen.getByRole('navigation', { name: '質問の一覧' })).getByRole('button', {
        name: /何で管理していますか/,
      }),
    );
    expect(store.getState().screen).toBe('page');
    expect(store.getState().room?.name).toBe(NAME);
    act(() => store.getState().setValue(id('tool'), 'paper'));
    expect(store.getState().room?.name).toBe(NAME); // 「匿名」で、答え始めない
  });

  it('メニューの「回答の確認」で、導入を離れる', async () => {
    const { store, user } = await typeName();
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(screen.getByRole('menuitem', { name: '回答の確認' }));
    expect(store.getState().screen).toBe('review');
    expect(store.getState().room?.name).toBe(NAME);
  });

  it('何も入れなければ、名前は決まらない（答え始めたときに、「匿名」）', async () => {
    const store = createStore('collaborate', null, null);
    renderApp(store);
    await userEvent.setup().click(screen.getByRole('button', { name: 'メニュー' }));
    await userEvent.setup().click(screen.getByRole('menuitem', { name: '回答の確認' }));
    expect(store.getState().room?.name).toBeNull();
  });
});

describe('確認を開いている間に、参照のみになった', () => {
  it.each(['ai', 'distribute', 'invite'] as const)(
    '%s：やり直し・読み込み・見直し・AI に送るは、回答を書き換えない',
    (mode) => {
      const store = createStore(mode);
      act(() => store.getState().setValue(id('tool'), 'excel'));
      expect(canSendToAi(store.getState())).toBe(mode === 'ai'); // 未送信の質問がある
      const before = store.getState().sheet;
      act(() => store.getState().receiveClosed('終わりました'));
      act(() => store.getState().reset()); // 「最初からやり直す」の確認を開いたまま、閉じられて、「やり直す」を押した
      act(() => store.getState().importSheet({ ...emptySheet(), answers: { tool: { value: 'paper' } } })); // 読み込みの確認も、同じ
      act(() => store.getState().reopen());
      expect(store.getState().sheet).toBe(before);
      expect(store.getState().screen).toBe('done'); // 導入に戻されない
      expect(canSendToAi(store.getState())).toBe(false);
    },
  );
});

describe('書き出しの説明は、読み込める（直せる）ときだけ「読み込むと続きから」と言う', () => {
  it.each(['ai', 'distribute', 'collaborate'] as const)('%s：直せる間は言い、参照のみでは言わない', async (mode) => {
    const store = createStore(mode);
    renderApp(store);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(screen.getByRole('menuitem', { name: '途中保存して書き出す' }));
    expect(screen.getByText(/あとで「ファイルから読み込む」と、続きから答えられます/)).toBeInTheDocument();
    act(() => store.getState().receiveClosed('終わりました'));
    expect(screen.queryByText(/あとで「ファイルから読み込む」/)).toBeNull();
  });
});

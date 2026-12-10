// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asSurveyHash, buildAnswersDoc, emptySheet, type QuestionId, toAnswersFile } from '../../src/shared';
import type { ServerMeta } from '../../src/web/features/session/api';
import { createHarness, fakeSessionApi, installBrowserFakes, renderApp, SAMPLE, surveyOf } from './support';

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

function boot(raw: Record<string, unknown> = SAMPLE, options: Parameters<typeof createHarness>[1] = {}) {
  const harness = createHarness(surveyOf(raw), options);
  renderApp(harness.store);
  return { ...harness, user: userEvent.setup() };
}

const qid = (id: string) => id as QuestionId;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const main = () => within(screen.getByRole('main'));
const footerButton = (name: string) => within(footerEl()).getByRole('button', { name });
const footerEl = (): HTMLElement => {
  const el = document.querySelector('footer');
  if (!el) throw new Error('フッタがありません');
  return el;
};

beforeEach(() => installBrowserFakes());

describe('導入 → ページ → 確認 → 完了', () => {
  it('導入：題・説明・所要時間・質問数・保存の説明を出し、「はじめる」で最初の質問へ', async () => {
    const { user } = boot();
    expect(main().getByRole('heading', { name: 'テストのアンケート' })).toBeInTheDocument();
    expect(main().getByText('説明です。')).toBeInTheDocument();
    expect(main().getByText('全 5 問（答えによって変わります）')).toBeInTheDocument();
    expect(main().getByText(/ブラウザにだけ保存され/)).toBeInTheDocument();
    await user.click(button('はじめる'));
    expect(main().getByRole('heading', { name: '何で管理していますか？' })).toBeInTheDocument();
  });

  it('必須が未回答のまま「次へ」を押すと、その場に理由を出して、進まない', async () => {
    const { user } = boot();
    await user.click(button('はじめる'));
    await user.click(button('次へ'));
    expect(main().getByRole('alert')).toHaveTextContent('答えてください');
    expect(main().getByRole('heading', { name: '何で管理していますか？' })).toBeInTheDocument();
    await user.click(main().getByRole('radio', { name: /Excel/ }));
    expect(main().queryByRole('alert')).toBeNull();
  });

  it('選ぶと、自動で次の質問へ進む。数字キーで選べ、Enter で次へ進める', async () => {
    const { user, store } = boot();
    await user.click(button('はじめる'));
    await user.keyboard('2'); // 「紙」
    expect(store.getState().sheet.answers.tool?.value).toBe('paper');
    await waitFor(() => expect(main().getByRole('heading', { name: '困りごと' })).toBeInTheDocument(), {
      timeout: 2000,
    });
    await user.keyboard('1{Enter}'); // 数字キーで、チェックを入れて、Enter で次へ
    expect(store.getState().sheet.answers.pain?.value).toEqual(['a']);
    expect(main().getByRole('heading', { name: '負担は？' })).toBeInTheDocument();
    await user.click(main().getByRole('radio', { name: '4' }));
    await waitFor(() => expect(main().getByRole('heading', { name: '理由は？' })).toBeInTheDocument(), {
      timeout: 2000,
    }); // 答えで現れた質問
    await user.click(main().getByRole('textbox'));
    await user.keyboard('急ぎ{Enter}'); // 入力欄の中の Enter でも、次へ
    expect(main().getByRole('heading', { name: '大事な順' })).toBeInTheDocument();
  });

  it('入力欄の中の数字キーは、文字として入る（選択肢は選ばれない）', async () => {
    const { user, store } = boot();
    act(() => {
      store.getState().setValue(qid('tool'), 'paper');
    });
    act(() => {
      store.getState().jumpTo(qid('why'));
    });
    await user.click(main().getByRole('textbox'));
    await user.keyboard('12');
    expect(store.getState().sheet.answers.why?.value).toBe('12');
  });

  it('ヘッダ：進み具合（n / 全問）。戻る・ページの位置', async () => {
    const { user } = boot();
    await user.click(button('はじめる'));
    expect(screen.getByRole('progressbar', { name: '回答の進み具合' })).toHaveAttribute(
      'aria-valuetext',
      '5 問中 0 問、回答済み',
    );
    expect(screen.getByText('1 / 5', { selector: '.ft-mid' })).toBeInTheDocument();
    await user.click(button('最初の画面へ'));
    expect(main().getByRole('button', { name: '続きから（0 / 5 問）' })).toBeInTheDocument();
  });

  it('確認画面：回答・状態・補足を一覧にし、必須の未回答を知らせ、「この回答を直す」で戻れる', async () => {
    const { user, store } = boot();
    act(() => {
      store.getState().setValue(qid('pain'), ['a', 'b']);
    });
    act(() => {
      store.getState().patchAnswer(qid('pain'), { comment: '補足の文' });
    });
    act(() => {
      store.getState().goToReview();
    });
    expect(main().getByRole('alert')).toHaveTextContent('必須の質問に、まだ答えていないものが 1 問あります');
    expect(button('完了')).toBeDisabled();
    const item = main().getByText('困りごと').closest('li');
    if (!item) throw new Error('確認の行がありません');
    expect(within(item).getByText('転記')).toBeInTheDocument(); // 選んだ選択肢は、チップごと
    expect(within(item).getByText('遅い')).toBeInTheDocument();
    expect(within(item).getByText('2 件')).toBeInTheDocument();
    expect(within(item).getByText('補足')).toBeInTheDocument(); // 補足のラベル
    expect(within(item).getByText('補足の文')).toBeInTheDocument(); // 引用
    expect(within(item).getByText('回答済み')).toBeInTheDocument();
    await user.click(main().getByRole('button', { name: /Q1　何で管理/ }));
    expect(main().getByRole('heading', { name: '何で管理していますか？' })).toBeInTheDocument();
    expect(button('確認に戻る')).toBeInTheDocument();
    await user.click(main().getByRole('radio', { name: /Excel/ }));
    await user.click(button('確認に戻る'));
    expect(button('完了')).toBeEnabled();
  });

  it('完了：お礼・返し方・書き出し（回答ファイル）。「回答を見直す」で、確認へ戻れる', async () => {
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) created.push(blob);
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    const { user, store } = boot({ ...SAMPLE, thanks: 'ありがとう！', returnTo: 'メールで返してください' });
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    act(() => {
      store.getState().goToReview();
    });
    await user.click(button('完了'));
    expect(main().getByRole('heading', { name: 'ご回答ありがとうございました' })).toBeInTheDocument();
    expect(main().getByText('ありがとう！')).toBeInTheDocument();
    expect(main().getByText('メールで返してください')).toBeInTheDocument();
    expect(main().getByText(/一部は未回答のまま書き出されます/)).toBeInTheDocument();

    await user.click(main().getByRole('button', { name: '回答ファイル（.md）' }));
    expect(created).toHaveLength(1);
    const text = await created[0]?.text();
    expect(text).toContain('```json oshiete-answers');
    expect(text).toContain('何で管理していますか？');
    expect(main().getByRole('status')).toHaveTextContent(/web-test-\d{8}-\d{4}\.answers\.md/);
    expect(store.getState().dirty).toBe(false);

    await user.click(button('回答を見直す'));
    expect(main().getByRole('heading', { name: '回答の確認' })).toBeInTheDocument();
    expect(store.getState().sheet.finished).toBe(false);
  });

  it('お名前を入れると、書き出すファイル名に入る', async () => {
    const created: { blob: Blob; name: string }[] = [];
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) created.push({ blob, name: '' });
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    const { user, store } = boot({ ...SAMPLE, askRespondent: true });
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    act(() => {
      store.getState().finish();
    });
    await user.type(main().getByRole('textbox', { name: 'お名前（任意）' }), '田中 太郎');
    expect(store.getState().sheet.respondent).toBe('田中 太郎');
    await user.click(main().getByRole('button', { name: 'JSON（.json）' }));
    expect(main().getByRole('status')).toHaveTextContent(/web-test-田中_太郎-\d{8}-\d{4}\.answers\.json/);
    const doc = JSON.parse((await created[0]?.blob.text()) ?? '{}');
    expect(doc.respondent).toEqual({ name: '田中 太郎' });
  });
});

describe('メニュー・読み込み・やり直し', () => {
  it('メニューは、外側のクリック・Esc で閉じる', async () => {
    const { user } = boot();
    const menuButton = button('メニュー');
    await user.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: '途中保存して書き出す' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    expect(menuButton).toHaveFocus(); // 隠れた項目にフォーカスを残さない（キーボードの利用者が、迷子にならない）
    await user.click(menuButton);
    await user.click(main().getByRole('heading', { name: 'テストのアンケート' }));
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('「途中保存して書き出す」：その場で、書き出しのダイアログを開く', async () => {
    const { user } = boot();
    await user.click(button('メニュー'));
    await user.click(screen.getByRole('menuitem', { name: '途中保存して書き出す' }));
    const dialog = screen.getByRole('dialog', { name: '回答を書き出す' });
    expect(within(dialog).getByRole('button', { name: '回答ファイル（.md）' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('最初からやり直す：確認してから、回答を消して導入へ。「やめる」なら、何も変わらない', async () => {
    const { user, store } = boot();
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    await user.click(button('メニュー'));
    await user.click(screen.getByRole('menuitem', { name: '最初からやり直す' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'やめる' }));
    expect(store.getState().sheet.answers.tool?.value).toBe('excel');
    await user.click(button('メニュー'));
    await user.click(screen.getByRole('menuitem', { name: '最初からやり直す' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'やり直す' }));
    expect(store.getState().sheet.answers).toEqual({});
    expect(main().getByRole('button', { name: 'はじめる' })).toBeInTheDocument();
  });

  it('回答ファイルを読み込むと、回答が入り、確認画面になる（いまの回答があれば、先に確認）', async () => {
    const survey = surveyOf(SAMPLE);
    const source = { ...emptySheet(), answers: { tool: { value: 'paper' }, why: { value: '急ぎ' } }, finished: true };
    const file = new File([toAnswersFile(survey, buildAnswersDoc(survey, source, { hash: 'h1' }))], 'a.answers.md', {
      type: 'text/markdown',
    });
    const { user, store } = boot(SAMPLE, { hash: asSurveyHash('h1') });
    act(() => {
      store.getState().setValue(qid('wish'), '今の回答');
    });
    await user.upload(screen.getByTestId('answers-file'), file);
    const dialog = await screen.findByRole('dialog', { name: '回答ファイルを読み込みますか？' });
    expect(within(dialog).getByText('いまの回答は、読み込む回答に置き換わります。')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '読み込む' }));
    await waitFor(() => expect(store.getState().screen).toBe('review'));
    expect(store.getState().sheet.answers).toEqual({ tool: { value: 'paper' }, why: { value: '急ぎ' } });
  });

  it('形式の違うファイルは、理由を日本語で見せて、回答を変えない', async () => {
    const { user, store } = boot();
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    await user.upload(
      screen.getByTestId('answers-file'),
      new File(['関係のない文章'], 'x.md', { type: 'text/markdown' }),
    );
    const dialog = await screen.findByRole('dialog', { name: '読み込めませんでした' });
    expect(dialog).toHaveTextContent(/回答ファイル|oshiete/);
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(store.getState().sheet.answers.tool?.value).toBe('excel');
  });
});

describe('左の「質問の一覧」', () => {
  it('回答すると記号が変わり、押すと、その質問へ飛べる（前へも後ろへも）', async () => {
    const { user, store } = boot();
    await user.click(button('はじめる'));
    const nav = within(screen.getByRole('navigation', { name: '質問の一覧' }));
    expect(nav.getByRole('button', { name: /何で管理/ })).toHaveTextContent('未回答');
    await user.click(main().getByRole('radio', { name: /Excel/ }));
    expect(nav.getByRole('button', { name: /何で管理/ })).toHaveTextContent('回答済み');
    await user.click(nav.getByRole('button', { name: /要望/ }));
    expect(main().getByRole('heading', { name: '要望' })).toBeInTheDocument();
    expect(nav.getByRole('button', { name: /要望/ })).toHaveAttribute('aria-current', 'true');
    expect(store.getState().errors).toEqual({}); // 必須の検査は、「次へ」のときだけ
    await user.click(nav.getByRole('button', { name: /何で管理/ }));
    expect(main().getByRole('heading', { name: '何で管理していますか？' })).toBeInTheDocument();
  });

  it('節ごとの画面：同じページの質問へは、スクロールして、題へフォーカスする', async () => {
    const { user } = boot({ ...SAMPLE, layout: 'section' });
    await user.click(button('はじめる'));
    const nav = within(screen.getByRole('navigation', { name: '質問の一覧' }));
    await user.click(nav.getByRole('button', { name: /負担は/ }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toHaveAttribute('id', 't-load');
  });

  it('「はじめに」「回答の確認」の項目で、導入・確認へ移れる', async () => {
    const { user } = boot();
    await user.click(button('はじめる'));
    const nav = within(screen.getByRole('navigation', { name: '質問の一覧' }));
    await user.click(nav.getByRole('button', { name: '回答の確認' }));
    expect(main().getByRole('heading', { name: '回答の確認' })).toBeInTheDocument();
    await user.click(nav.getByRole('button', { name: 'はじめに' }));
    expect(main().getByRole('heading', { name: 'テストのアンケート' })).toBeInTheDocument();
  });

  it('ヘッダの「質問の一覧」で、広い画面は、左の一覧を閉じる・開く', async () => {
    const { user, store } = boot();
    const toggle = button('質問の一覧');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(screen.queryByRole('navigation', { name: '質問の一覧' })).toBeNull();
    expect(store.getState().outlineOpen).toBe(false);
    await user.click(toggle);
    expect(screen.getByRole('navigation', { name: '質問の一覧' })).toBeInTheDocument();
  });

  it('狭い画面：ボタンでドロワーを開き、質問を押すと飛んで閉じる。外側のクリックでも閉じる', async () => {
    installBrowserFakes({ wide: false });
    const { user } = boot();
    expect(screen.queryByRole('navigation', { name: '質問の一覧' })).toBeNull();
    await user.click(button('質問の一覧'));
    const drawer = screen.getByRole('dialog', { name: '質問の一覧' });
    await user.click(within(drawer).getByRole('button', { name: /要望/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(main().getByRole('heading', { name: '要望' })).toBeInTheDocument();

    await user.click(button('質問の一覧'));
    fireEvent.click(screen.getByRole('dialog', { name: '質問の一覧' }), { clientX: 400, clientY: 300 }); // ダイアログの外（背景）
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('保存できないとき（縮退）', () => {
  it('自動保存が使えないと、常時の警告を出し、ヘッダにも「自動保存なし」', () => {
    boot(SAMPLE, { storageWritable: false });
    expect(screen.getByRole('alert')).toHaveTextContent('このブラウザでは自動保存が使えません');
    expect(screen.getByText('自動保存なし')).toBeInTheDocument();
  });

  it('保存できているときは、警告を出さない', () => {
    boot();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('AI モード', () => {
  const live = () => {
    const api = fakeSessionApi();
    const harness = boot(SAMPLE, { api });
    return { ...harness, api };
  };
  const send = () => screen.getByRole('button', { name: /^AI に送る/ });

  it('ヘッダに「AI に送る」を常に出す：送る内容がなければ押せず、回答すると「未送信 n 問」', async () => {
    const { user } = live();
    expect(send()).toBeDisabled();
    expect(send()).toHaveTextContent('AI に送る');
    await user.click(button('はじめる'));
    await user.click(main().getByRole('radio', { name: /Excel/ }));
    expect(send()).toBeEnabled();
    expect(send()).toHaveTextContent('AI に送る（未送信 1 問）');
  });

  it('オフラインでは、出さない', () => {
    boot();
    expect(screen.queryByRole('button', { name: /AI に送る/ })).toBeNull();
  });

  it('回答の途中（必須が未回答のページ）から、そのまま送れて、待機画面になる', async () => {
    const { user, api, store } = live();
    await user.click(button('はじめる'));
    act(() => {
      store.getState().jumpTo(qid('pain'));
    });
    await user.click(main().getByRole('checkbox', { name: /転記/ }));
    await user.click(send());
    expect(api.submit).toHaveBeenCalledWith(
      expect.objectContaining({ finished: false, answers: { pain: { value: ['a'] } } }),
    );
    expect(await main().findByRole('heading', { name: 'AI が次の質問を考えています…' })).toBeInTheDocument();
    expect(send()).toBeDisabled(); // 送った直後は、送る内容がない
  });

  it('返事待ちの間も、「これまでの回答を見る」から直せて、直すとまた送れる', async () => {
    const { user, store } = live();
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    await user.click(send());
    await user.click(await main().findByRole('button', { name: 'これまでの回答を見る' }));
    await user.click(
      main().getAllByRole('button', { name: 'この回答を直す' })[0] ??
        main().getByRole('button', { name: 'この回答を直す' }),
    );
    await user.click(main().getByRole('radio', { name: /紙/ }));
    expect(send()).toHaveTextContent('AI に送る（未送信 1 問）');
  });

  it('確認画面の主ボタンも「AI に送る」：必須が残っていても押せる', async () => {
    const { user, api, store } = live();
    act(() => {
      store.getState().setValue(qid('wish'), '要望です');
    });
    act(() => {
      store.getState().goToReview();
    });
    expect(main().getByRole('alert')).toHaveTextContent('このまま、途中までの回答を AI に送ることもできます');
    const footer = within(footerEl());
    expect(footer.getByRole('button', { name: 'AI に送る' })).toBeEnabled();
    await user.click(footer.getByRole('button', { name: 'AI に送る' }));
    expect(api.submit).toHaveBeenCalledOnce();
  });

  it('送れなかったときは、確認画面に理由を出し、回答は残る', async () => {
    const api = fakeSessionApi({
      submit: vi.fn(async () => ({ ok: false as const, errors: [{ kind: 'network' as const }] })),
    });
    const { user, store } = boot(SAMPLE, { api });
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    act(() => {
      store.getState().goToReview();
    });
    await user.click(within(footerEl()).getByRole('button', { name: 'AI に送る' }));
    expect(await main().findByText(/送れませんでした/)).toBeInTheDocument();
    expect(screen.getByText(/AI につながっていません/)).toBeInTheDocument();
    expect(store.getState().sheet.answers.tool?.value).toBe('excel');
  });

  it('回答の途中に新しい質問が届いても、移らない：トーストと、左の一覧の「新着」だけ。開くと印が消える', async () => {
    const { user, store } = live();
    await user.click(button('はじめる'));
    const next = surveyOf({
      ...SAMPLE,
      sections: [
        ...SAMPLE.sections,
        { title: '深掘り', round: 2, questions: [{ id: 'deep', type: 'text', title: 'もう少し教えてください' }] },
      ],
    });
    act(() => store.getState().receiveSurvey({ survey: next, hash: asSurveyHash('h2'), meta: meta({ round: 2 }) }));
    expect(main().getByRole('heading', { name: '何で管理していますか？' })).toBeInTheDocument();
    expect(screen.getByText('AI から新しい質問が届きました（1 問）')).toBeInTheDocument();
    const nav = within(screen.getByRole('navigation', { name: '質問の一覧' }));
    const item = nav.getByRole('button', { name: /もう少し教えて/ });
    expect(item).toHaveTextContent('新着');
    await user.click(item);
    expect(main().getByRole('heading', { name: 'もう少し教えてください' })).toBeInTheDocument();
    expect(nav.getByRole('button', { name: /もう少し教えて/ })).not.toHaveTextContent('新着');
    expect(main().getByText('AI からの追加の質問')).toBeInTheDocument();
  });

  it('待機画面に届くと、新しい節の最初の質問へ。AI のメッセージ（節の説明）も見える', async () => {
    const { user, store } = live();
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    await user.click(send());
    const next = surveyOf({
      ...SAMPLE,
      sections: [
        ...SAMPLE.sections,
        {
          title: '深掘り',
          round: 2,
          description: 'もう少し聞かせてください',
          questions: [{ id: 'deep', type: 'text', title: 'もう少し教えてください' }],
        },
      ],
    });
    act(() => store.getState().receiveSurvey({ survey: next, hash: asSurveyHash('h2'), meta: meta({ round: 2 }) }));
    expect(await main().findByRole('heading', { name: 'もう少し教えてください' })).toBeInTheDocument();
    expect(main().getByText('もう少し聞かせてください')).toBeInTheDocument();
  });

  it('AI からのメッセージ：画面をふさがず、ベルに未読の数が付く。押すとモーダルで読め（Markdown）、読むと未読が消える', async () => {
    const { user, store } = live();
    act(() => {
      store.getState().setValue(qid('tool'), 'excel');
    });
    await user.click(send());
    expect(button('AI からのメッセージ')).toBeInTheDocument(); // 未読なし
    const messages = [
      { id: 'm2', round: 2, at: '2026-12-02T06:30:00Z', body: '**ここまでで十分**です。追加の質問は、ありません。' },
      { id: 'm1', round: 1, at: '2026-12-02T06:00:00Z', body: '最初のメッセージ' },
    ];
    act(() => store.getState().receiveSurvey({ survey: surveyOf(SAMPLE), hash: null, meta: meta({ messages }) }));
    expect(main().getByRole('heading', { name: '回答の確認' })).toBeInTheDocument(); // 待っていた：確認画面へ
    expect(screen.queryByText('ここまでで十分')).toBeNull(); // 画面には出さない
    const bell = await screen.findByRole('button', { name: 'AI からのメッセージ（未読 2 件）' });

    await user.click(bell);
    const dialog = screen.getByRole('dialog', { name: 'AI からのメッセージ' });
    expect(within(dialog).getByText('ここまでで十分').tagName).toBe('STRONG');
    expect(within(dialog).getByText('最初のメッセージ')).toBeInTheDocument();
    expect(within(dialog).getAllByText('新着')).toHaveLength(2);

    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('AI からのメッセージ')).toBeInTheDocument(); // 読んだので、未読の印は消える

    await user.click(button('メニュー')); // メニューからも、同じモーダル
    await user.click(screen.getByRole('menuitem', { name: 'AI からのメッセージ' }));
    expect(within(screen.getByRole('dialog', { name: 'AI からのメッセージ' })).queryByText('新着')).toBeNull();
  });

  it('メッセージがなければ、モーダルは「まだ…ありません」', async () => {
    const { user } = live();
    await user.click(button('AI からのメッセージ'));
    expect(screen.getByText('まだ、AI からのメッセージはありません。')).toBeInTheDocument();
  });

  it('待機画面：AI が気づかないときの案内を出す', () => {
    const { store } = live();
    act(() => store.getState().showWait());
    expect(main().getByText('AI が気づかないときは、AI に「送りました」と伝えてください。')).toBeInTheDocument();
  });

  describe('終了したあと（見るだけ）', () => {
    const closed = async () => {
      const harness = live();
      harness.store.getState().setValue(qid('tool'), 'excel');
      act(() => harness.store.getState().receiveClosed('ご協力ありがとうございました。'));
      return harness;
    };

    it('完了画面：AI のメッセージと「回答を見る」を出し、「AI に送る」「回答を見直す」は出さない', async () => {
      await closed();
      expect(main().getByText('ご協力ありがとうございました。')).toBeInTheDocument();
      expect(main().getByRole('button', { name: '回答を見る' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /AI に送る/ })).toBeNull();
      expect(screen.queryByRole('button', { name: '回答を見直す' })).toBeNull();
    });

    it('「回答を見る」：回答の一覧は出るが、直す・完了・送るの操作はない。「戻る」で完了画面へ', async () => {
      const { user } = await closed();
      await user.click(main().getByRole('button', { name: '回答を見る' }));
      expect(main().getByRole('heading', { name: '回答の確認' })).toBeInTheDocument();
      expect(main().getByText('Excel')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /直す/ })).toBeNull();
      expect(main().queryByRole('alert')).toBeNull(); // 必須の未回答（order など）も、案内しない
      expect(screen.queryByRole('button', { name: /^(完了|AI に送る)/ })).toBeNull();
      expect(screen.queryByRole('radio')).toBeNull();
      await user.click(footerButton('戻る'));
      expect(main().getByText('ご協力ありがとうございました。')).toBeInTheDocument();
    });

    it('質問の一覧は使える：押すと、その質問の回答（確認画面の行）へ。「はじめに」はない', async () => {
      const { user, store } = await closed();
      const nav = screen.getByRole('navigation', { name: '質問の一覧' });
      expect(within(nav).queryByRole('button', { name: 'はじめに' })).toBeNull();
      await user.click(within(nav).getByRole('button', { name: /何で管理/ }));
      expect(store.getState().screen).toBe('review');
      expect(main().getByRole('heading', { name: '回答の確認' })).toBeInTheDocument();
      expect(screen.queryByRole('radio')).toBeNull();
    });

    it('ベル・メニューの書き出しは使える。読み込み・やり直しは、メニューにない', async () => {
      const { user, store } = live();
      act(() =>
        store.getState().receiveSurvey({
          survey: store.getState().survey,
          hash: null,
          meta: meta({ messages: [{ id: 'm1', round: 1, at: '', body: '最後のメッセージ' }] }),
        }),
      );
      act(() => store.getState().receiveClosed('ご協力ありがとうございました。'));
      await user.click(screen.getByRole('button', { name: /^AI からのメッセージ/ }));
      expect(
        within(screen.getByRole('dialog', { name: 'AI からのメッセージ' })).getByText(/最後のメッセージ/),
      ).toBeVisible();
      await user.click(
        within(screen.getByRole('dialog', { name: 'AI からのメッセージ' })).getByRole('button', { name: '閉じる' }),
      );
      await user.click(button('メニュー'));
      expect(screen.getByRole('menuitem', { name: '途中保存して書き出す' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'ファイルから読み込む' })).toBeNull();
      expect(screen.queryByRole('menuitem', { name: '最初からやり直す' })).toBeNull();
    });
  });

  it('再接続中は、ヘッダに出す', () => {
    const { store } = live();
    act(() => store.getState().setReconnecting(true));
    expect(screen.getByText('再接続中…')).toBeVisible();
  });
});

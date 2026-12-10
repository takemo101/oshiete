// @vitest-environment jsdom
// compare（デザイン比較）の画面：選ぶ・意見・ピン付きコメント・html プレビューの隔離・拡大ビューア・「別の案を見たい」。
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AnswerNotes,
  asSurveyHash,
  emptySheet,
  PINS_MAX,
  type Pin,
  parseOptionId,
  parseQuestionId,
  type Survey,
  toPercent,
} from '../../src/shared';
import { htmlDocument, htmlHeightOf } from '../../src/web/features/compare/html-frame';
import { percentIn } from '../../src/web/features/compare/pins';
import { fitView, zoomAt } from '../../src/web/features/compare/view-math';
import type { ServerMeta } from '../../src/web/features/session/api';
import type { AppStore } from '../../src/web/store/state';
import { createHarness, fakeSessionApi, installBrowserFakes, renderApp, surveyOf } from './support';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const HTML_WITH_SCRIPT = '<div style="height:100%">モック</div><script>window.parent.document.title="pwned"</script>';

const option = (id: string, label: string, extra: Record<string, unknown> = {}) => ({ id, label, ...extra });

/** 検査済みのピン（案の id・位置は、スマートコンストラクタで作る） */
function pin(opt: string, block: number, x: number, y: number, text: string): Pin {
  const id = parseOptionId(opt);
  if (!id.ok) throw new Error(id.errors.join(' '));
  return { opt: id.value, block, x: toPercent(x), y: toPercent(y), text };
}

const DESIGN = (() => {
  const parsed = parseQuestionId('design');
  if (!parsed.ok) throw new Error(parsed.errors.join(' '));
  return parsed.value;
})();

const OTHER = (() => {
  const parsed = parseQuestionId('other');
  if (!parsed.ok) throw new Error(parsed.errors.join(' '));
  return parsed.value;
})();

/** 回答を、画面の外から直す（画面が追いつくまで、待つ） */
function give(store: AppStore, patch: AnswerNotes): void {
  act(() => store.getState().patchAnswer(DESIGN, patch));
}

function found<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`${what} が見つかりません`);
  return value;
}

async function pause(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

/** compare を 1 つだけ持つ定義（1 問ずつ） */
function compareSurvey(question: Record<string, unknown> = {}, more: readonly Record<string, unknown>[] = []): Survey {
  return surveyOf({
    id: 'compare-test',
    title: '比較のテスト',
    layout: 'question',
    sections: [
      {
        title: 'デザイン',
        questions: [
          {
            id: 'design',
            type: 'compare',
            title: '申請画面は、どれが良いですか？',
            allowPass: true,
            recommended: 'b',
            why: '件数が多いからです',
            options: [
              option('a', '案 A', {
                description: '一覧で**速く**見る',
                aside: '**向いている人**：毎日使う人',
                pros: ['探しやすい'],
                cons: ['スマホで窮屈'],
                preview: [
                  { type: 'image', src: PNG, alt: '一覧の画面', caption: '一覧の画面' },
                  { type: 'html', content: HTML_WITH_SCRIPT, height: 200 },
                ],
              }),
              option('b', '案 B', {
                preview: [
                  { type: 'mermaid', content: 'flowchart LR\n A-->B' },
                  { type: 'code', code: 'const a = 1;', lang: 'ts' },
                ],
              }),
              option('c', '案 C', { preview: [{ type: 'markdown', content: '**説明**です' }] }),
              ...more,
            ],
            ...question,
          },
        ],
      },
    ],
  });
}

/** `.cmp-frame` の大きさを、200 × 100・左上が (0, 0) と見なす（jsdom は、何も測れない） */
function stubFrameBoxes() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const frame = this.classList.contains('cmp-frame');
    const w = frame ? 200 : 0;
    const h = frame ? 100 : 0;
    return { x: 0, y: 0, left: 0, top: 0, width: w, height: h, right: w, bottom: h, toJSON: () => ({}) };
  });
}

function setup(survey: Survey = compareSurvey(), options: Parameters<typeof createHarness>[1] = {}) {
  installBrowserFakes();
  Element.prototype.setPointerCapture = vi.fn();
  const harness = createHarness(survey, options);
  harness.store.getState().start();
  renderApp(harness.store);
  const answer = () => harness.store.getState().sheet.answers.design;
  const card = (label: string) => {
    const el = document.querySelector<HTMLElement>(
      `.cmp-card[data-oid="${survey.questions.flatMap((q) => ('options' in q ? q.options : [])).find((o) => o.label === label)?.id}"]`,
    );
    if (!el) throw new Error(`カードがありません: ${label}`);
    return within(el);
  };
  return { ...harness, answer, card, user: userEvent.setup() };
}

const pinMode = (name = 'コメントを付ける C') =>
  screen.getByRole('button', { name: new RegExp(name.replace(' C', '')) });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('案のカード', () => {
  beforeEach(() => installBrowserFakes());

  it('ヘッダ・説明・おすすめ・補足・メリット／デメリットが出る。選択は、勝手にされない', () => {
    setup();
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'false',
    ]);
    expect(screen.getByText('件数が多いからです')).toBeInTheDocument();
    expect(screen.getAllByText('★ おすすめ')).toHaveLength(2); // 理由の上と、案 B のカード
    expect(screen.getByText('速く')).toBeInTheDocument();
    expect(screen.getByText('向いている人')).toBeInTheDocument();
    expect(screen.getByText('探しやすい')).toBeInTheDocument();
    expect(screen.getByText('スマホで窮屈')).toBeInTheDocument();
  });

  it('列数：columns があればそれ・なければ 2、3 案はその数・4 案以上は 2 列', () => {
    setup(compareSurvey({ columns: 4 }));
    expect(document.querySelector('.cmp-grid')).toHaveAttribute('data-cols', '4');
    document.body.innerHTML = '';
    setup(compareSurvey());
    expect(document.querySelector('.cmp-grid')).toHaveAttribute('data-cols', '3');
    document.body.innerHTML = '';
    setup(compareSurvey({}, [option('d', '案 D', { preview: [{ type: 'markdown', content: 'D' }] })]));
    expect(document.querySelector('.cmp-grid')).toHaveAttribute('data-cols', '2');
  });

  it('1 つ選ぶ（pick: one）：ヘッダを押すと選ばれる。選び直せる。自動では次へ進まない', async () => {
    const { answer, store, user } = setup();
    await user.click(screen.getByRole('radio', { name: /案 A/ }));
    expect(answer()).toEqual({ value: 'a' });
    expect(screen.getByRole('radio', { name: /案 A/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('✓ 選択中')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /案 C/ }));
    expect(answer()).toEqual({ value: 'c' });
    await pause(450); // 自動で次へ進む時間（350ms）を過ぎても
    expect(store.getState().screen).toBe('page');
  });

  it('いくつでも（pick: multi）：押すたびに入り切りし、案の並びの順で入る。全部外すと、値は消える', async () => {
    const { answer, user } = setup(compareSurvey({ pick: 'multi' }));
    await user.click(screen.getByRole('checkbox', { name: /案 C/ }));
    await user.click(screen.getByRole('checkbox', { name: /案 A/ }));
    expect(answer()).toEqual({ value: ['a', 'c'] });
    await user.click(screen.getByRole('checkbox', { name: /案 C/ }));
    await user.click(screen.getByRole('checkbox', { name: /案 A/ }));
    expect(answer()).toBeUndefined();
  });

  it('数字キー（1〜9）で選べる', async () => {
    const { answer, user } = setup();
    await user.keyboard('2');
    expect(answer()).toEqual({ value: 'b' });
    await user.keyboard('3');
    expect(answer()).toEqual({ value: 'c' });
  });

  it('プレビューを押しても、案は選ばれない', async () => {
    const { answer, user } = setup();
    await user.click(screen.getByRole('img', { name: '一覧の画面' }));
    await user.click(screen.getByText('向いている人'));
    expect(answer()).toBeUndefined();
  });
});

describe('プレビューのブロック', () => {
  it('画像：alt とキャプション。許されない src は、表示しない', () => {
    setup();
    expect(screen.getByRole('img', { name: '一覧の画面' })).toHaveAttribute('src', PNG);
    expect(screen.getAllByText('一覧の画面').length).toBeGreaterThan(0); // キャプション
    document.body.innerHTML = '';
    const unsafe = surveyOf({
      id: 'unsafe-img',
      title: 't',
      sections: [
        {
          questions: [
            {
              id: 'design',
              type: 'compare',
              title: 'どれ',
              options: [
                option('a', 'A', { preview: [{ type: 'image', src: 'javascript:alert(1)' }] }),
                option('b', 'B', { preview: [{ type: 'markdown', content: 'b' }] }),
              ],
            },
          ],
        },
      ],
    });
    setup(unsafe);
    expect(document.querySelector('img.cmp-img')).toBeNull();
    expect(screen.getByText('画像を表示できません。')).toBeInTheDocument();
  });

  it('code：言語のラベルと、<pre><code>。markdown：描画される', () => {
    setup();
    const code = document.querySelector('.cmp-code pre code');
    expect(code?.textContent).toBe('const a = 1;');
    expect(screen.getByText('ts')).toBeInTheDocument();
    expect(screen.getByText('説明', { selector: 'strong' })).toBeInTheDocument();
  });

  it('mermaid：描けない環境では、元の記述を見せる', async () => {
    setup();
    expect(await screen.findByText(/flowchart LR/)).toBeInTheDocument();
    expect(screen.getByText('図を描けなかったため、元の記述を表示しています')).toBeInTheDocument();
  });

  it('html：sandbox=""（スクリプトなし）の iframe。srcdoc の先頭に CSP。スクリプトは、実行できる形で入らない', () => {
    setup();
    const iframe = found(document.querySelector('iframe'), 'iframe');
    expect(iframe.getAttribute('sandbox')).toBe(''); // allow-scripts・allow-same-origin など、何も許していない
    expect(iframe.outerHTML.slice(0, iframe.outerHTML.indexOf('srcdoc'))).not.toContain('allow-');
    expect(iframe.getAttribute('srcdoc')).toContain(
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:",
    );
    expect(iframe.style.height).toBe('200px');
    expect(iframe).toHaveAttribute('title', '案 A・モックアップ');
    // 画面（親の文書）に、<script> は、できない。中身の script は、srcdoc（文字）の中にあり、sandbox が止める
    expect(document.querySelector('script')).toBeNull();
    const parsed = new DOMParser().parseFromString(iframe.srcdoc, 'text/html');
    const first = parsed.head.firstElementChild;
    expect(first?.getAttribute('charset')).toBe('utf-8');
    expect(parsed.head.querySelector('meta[http-equiv="Content-Security-Policy"]')).not.toBeNull();
  });

  it('html の高さ：120〜900 に収める（省略は 280）', () => {
    expect([htmlHeightOf(undefined), htmlHeightOf(50), htmlHeightOf(500), htmlHeightOf(5000)]).toEqual([
      280, 120, 500, 900,
    ]);
    expect(htmlDocument('<p>x</p>')).toMatch(
      /^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/,
    );
  });
});

describe('案ごとの意見', () => {
  it('開閉できる。書くと回答の notes に入り、選ばなくても残る。空にすると消える', async () => {
    const { answer, card, user } = setup();
    const toggle = card('案 B').getByRole('button', { name: '＋ この案への意見（選ばない案でも、書いておけます）' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    await user.type(card('案 B').getByRole('textbox', { name: '案 Bへの意見' }), '色が好き');
    expect(answer()).toEqual({ notes: { b: '色が好き' } });
    await user.click(screen.getByRole('radio', { name: /案 A/ }));
    expect(answer()).toEqual({ value: 'a', notes: { b: '色が好き' } });
    await user.clear(card('案 B').getByRole('textbox', { name: '案 Bへの意見' }));
    expect(answer()).toEqual({ value: 'a' });
  });

  it('意見が入っていれば、最初から開いている', () => {
    const { store } = createHarness(compareSurvey());
    give(store, { notes: { c: '短い' } });
    installBrowserFakes();
    store.getState().start();
    renderApp(store);
    const area = within(
      found(document.querySelector<HTMLElement>('.cmp-card[data-oid="c"]'), '案 C のカード'),
    ).getByRole('textbox', { name: '案 Cへの意見' });
    expect(area).toBeVisible();
    expect(area).toHaveValue('短い');
  });

  it('「わからない」を押しても、意見とピンは残る', async () => {
    const { answer, store, user } = setup();
    give(store, {
      notes: { a: '意見' },
      pins: [pin('a', 0, 10, 20, 'ここ')],
    });
    await user.click(screen.getByRole('button', { name: 'わからない' }));
    expect(answer()).toMatchObject({ pass: 'unknown', notes: { a: '意見' }, pins: [{ text: 'ここ' }] });
  });
});

describe('ピン付きコメント', () => {
  /** コメントモードにして、案 A の画像の (50, 25) を押す → { x: 25, y: 25 }（枠は 200 × 100） */
  async function placePinOnImage(user: UserEvent) {
    if (pinMode().getAttribute('aria-pressed') !== 'true') await user.click(pinMode());
    fireEvent.click(screen.getByRole('button', { name: '案 A・画像にピンを付ける' }), {
      clientX: 50,
      clientY: 25,
      detail: 1,
    });
  }

  beforeEach(() => stubFrameBoxes());

  it('C キーで、コメントモードの入り切り（入力中は効かない）。モードの間だけ、受け皿が出る', async () => {
    const { card, user } = setup();
    expect(pinMode()).toHaveAttribute('aria-pressed', 'false');
    await user.keyboard('c');
    expect(pinMode()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '案 A・画像にピンを付ける' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(pinMode()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: /にピンを付ける/ })).toBeNull();
    await user.click(card('案 A').getByRole('button', { name: /この案への意見/ }));
    await user.type(card('案 A').getByRole('textbox', { name: '案 Aへの意見' }), 'cc');
    expect(pinMode()).toHaveAttribute('aria-pressed', 'false');
    expect(card('案 A').getByRole('textbox', { name: '案 Aへの意見' })).toHaveValue('cc');
  });

  it('押した位置（箱の %）にピンが立ち、Enter で確定する。番号つきで、一覧にも出る', async () => {
    const { answer, user } = setup();
    await placePinOnImage(user);
    const input = screen.getByRole('textbox', { name: 'ピン 1 のコメント' });
    expect(input).toHaveFocus();
    await user.type(input, '文字が小さい{Enter}');
    expect(answer()?.pins).toEqual([{ opt: 'a', block: 0, x: 25, y: 25, text: '文字が小さい' }]);
    expect(screen.queryByRole('textbox', { name: /のコメント/ })).toBeNull();
    expect(document.querySelector('.cmp-pin[data-pin-index="0"]')).toHaveTextContent('1');
    const list = screen.getByRole('region', { name: /ピン付きコメント/ });
    expect(within(list).getByText('#1')).toBeInTheDocument();
    expect(within(list).getByText('案 A・画像')).toBeInTheDocument();
    expect(within(list).getByText('文字が小さい')).toBeInTheDocument();
  });

  it('Shift+Enter は改行。Esc は取り消し（ピンは立たない）。空のまま確定したら、捨てる', async () => {
    const { answer, user } = setup();
    await placePinOnImage(user);
    await user.type(screen.getByRole('textbox', { name: 'ピン 1 のコメント' }), '一行目{Shift>}{Enter}{/Shift}二行目');
    expect(screen.getByRole('textbox', { name: 'ピン 1 のコメント' })).toHaveValue('一行目\n二行目');
    await user.keyboard('{Escape}');
    expect(answer()).toBeUndefined();
    expect(document.querySelector('.cmp-pin')).toBeNull();

    await placePinOnImage(user);
    await user.keyboard('{Enter}'); // 空のまま
    expect(answer()).toBeUndefined();
    expect(document.querySelector('.cmp-pin')).toBeNull();
    expect(screen.queryByRole('region', { name: /ピン付きコメント/ })).toBeNull();
  });

  it('立っているピンを押すと、直せる・削除できる。空にして確定しても、捨てられる', async () => {
    const { answer, user } = setup();
    await placePinOnImage(user);
    await user.type(screen.getByRole('textbox', { name: 'ピン 1 のコメント' }), '最初{Enter}');
    await user.click(screen.getByRole('button', { name: /^ピン 1：最初/ }));
    const input = screen.getByRole('textbox', { name: 'ピン 1 のコメント' });
    expect(input).toHaveValue('最初');
    await user.clear(input);
    await user.type(input, '直した{Enter}');
    expect(answer()?.pins).toEqual([{ opt: 'a', block: 0, x: 25, y: 25, text: '直した' }]);

    await user.click(screen.getByRole('button', { name: /^ピン 1：直した/ }));
    await user.click(screen.getByRole('button', { name: '削除' }));
    expect(answer()).toBeUndefined();

    await placePinOnImage(user);
    await user.type(screen.getByRole('textbox', { name: 'ピン 1 のコメント' }), 'あとで消す{Enter}');
    await user.click(screen.getByRole('button', { name: /^ピン 1：あとで消す/ }));
    await user.clear(screen.getByRole('textbox', { name: 'ピン 1 のコメント' }));
    await user.keyboard('{Enter}');
    expect(answer()).toBeUndefined();
  });

  it('ドラッグで動かせる（動かしても、コメントの編集は開かない）。矢印キーでも動く', async () => {
    const { answer, user } = setup();
    await placePinOnImage(user);
    await user.type(screen.getByRole('textbox', { name: 'ピン 1 のコメント' }), '動かす{Enter}');
    const marker = screen.getByRole('button', { name: /^ピン 1：動かす/ });
    fireEvent.pointerDown(marker, { pointerId: 1, button: 0, clientX: 50, clientY: 25 });
    fireEvent.pointerMove(marker, { pointerId: 1, clientX: 120, clientY: 75 });
    fireEvent.pointerUp(marker, { pointerId: 1, clientX: 120, clientY: 75 });
    fireEvent.click(marker);
    expect(answer()?.pins).toEqual([{ opt: 'a', block: 0, x: 35, y: 50, text: '動かす' }]); // つかんだ位置のずれ（50, 25）を引く
    expect(screen.queryByRole('textbox', { name: /のコメント/ })).toBeNull();

    fireEvent.keyDown(marker, { key: 'ArrowLeft' });
    expect(answer()?.pins?.[0]).toMatchObject({ x: 33, y: 50 });
    fireEvent.keyDown(marker, { key: 'ArrowDown', shiftKey: true });
    expect(answer()?.pins?.[0]).toMatchObject({ x: 33, y: 60 });
  });

  it('箱の外へ出しても、端（0〜100）に収まる', () => {
    expect(percentIn({ left: 10, top: 10, width: 200, height: 100 }, 500, -50)).toEqual({ x: 100, y: 0 });
    expect(percentIn({ left: 0, top: 0, width: 0, height: 0 }, 5, 5)).toEqual({ x: 0, y: 0 });
  });

  it('一覧のどこを押しても、対応するピンが光る', async () => {
    const { store, user } = setup();
    give(store, {
      pins: [pin('a', 0, 10, 10, '一つ目'), pin('c', 0, 80, 80, '二つ目')],
    });
    await user.click(screen.getByText('二つ目'));
    expect(document.querySelector('.cmp-pin[data-pin-index="1"]')).toHaveAttribute('data-hot');
    expect(document.querySelector('.cmp-pin[data-pin-index="0"]')).not.toHaveAttribute('data-hot');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    await user.click(screen.getByText('一つ目'));
    expect(document.querySelector('.cmp-pin[data-pin-index="0"]')).toHaveAttribute('data-hot');
  });

  it(`ピンは ${PINS_MAX} 個まで：それ以上は立たず、知らせる`, async () => {
    const { answer, store, user } = setup();
    const many = Array.from({ length: PINS_MAX }, (_, i) => pin('a', 0, i, 10, `p${i}`));
    give(store, { pins: many });
    await placePinOnImage(user);
    expect(screen.queryByRole('textbox', { name: /のコメント/ })).toBeNull();
    expect(screen.getByText(/ピンは 50 個までです/)).toBeInTheDocument();
    expect(answer()?.pins).toHaveLength(PINS_MAX);
  });

  it('モードを切り替えても、プレビューを押しただけでは、案は選ばれない', async () => {
    const { answer, user } = setup();
    await placePinOnImage(user);
    await user.keyboard('{Escape}');
    expect(answer()).toBeUndefined();
  });
});

describe('拡大ビューア', () => {
  beforeEach(() => stubFrameBoxes());

  const open = async (user: UserEvent) => {
    await user.click(screen.getByRole('button', { name: '案 A・画像を拡大' }));
    return screen.getByRole('dialog', { name: '案 A・画像の拡大表示' });
  };

  it('プレビューごとの「拡大」ボタンで開く（image・html・mermaid だけ）。倍率ボタンでズームする', async () => {
    const { user } = setup();
    expect(screen.getAllByRole('button', { name: /を拡大$/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      '案 A・画像を拡大',
      '案 A・モックアップを拡大',
      '案 B・図を拡大',
    ]);
    const dialog = await open(user);
    const zoom = within(dialog).getByRole('status', { hidden: true });
    const before = zoom.textContent;
    await user.click(within(dialog).getByRole('button', { name: '大きくする' }));
    expect(zoom.textContent).not.toBe(before);
    await user.keyboard('0');
    expect(zoom.textContent).toBe(before);
    await user.keyboard('+');
    expect(zoom.textContent).not.toBe(before);
    await user.keyboard('-');
    expect(zoom.textContent).toBe(before);
  });

  it('プレビューそのものを押しても開く。コメントモードの間は、その面が、ピンを立てる受け皿に替わる', async () => {
    const { user } = setup();
    const shield = found(document.querySelector('.cmp-card[data-oid="a"] .cmp-hit-zoom'), '押すと拡大する面');
    await user.click(shield);
    expect(screen.getByRole('dialog', { name: '案 A・画像の拡大表示' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '閉じる' }));
    await user.click(pinMode());
    expect(document.querySelector('.cmp-hit-zoom')).toBeNull();
    expect(screen.getByRole('button', { name: '案 A・画像にピンを付ける' })).toBeInTheDocument();
  });

  it('ビューアの中でも、ピンを立てられる。同じ回答の pins に入り、閉じるとカードに出る', async () => {
    const { answer, user } = setup();
    const dialog = await open(user);
    await user.click(within(dialog).getByRole('button', { name: /コメントを付ける/ }));
    const viewport = within(dialog).getByRole('application');
    const stage = found(dialog.querySelector<HTMLElement>('.cmp-stage'), '拡大の枠');
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 400,
      height: 200,
      right: 400,
      bottom: 200,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(viewport, { pointerId: 1, button: 0, clientX: 100, clientY: 150 });
    fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 100, clientY: 150 });
    await user.type(within(dialog).getByRole('textbox', { name: 'ピン 1 のコメント' }), 'ズームして見た{Enter}');
    expect(answer()?.pins).toEqual([{ opt: 'a', block: 0, x: 25, y: 75, text: 'ズームして見た' }]);
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('.cmp-grid .cmp-pin[data-pin-index="0"]')).toHaveTextContent('1');
  });

  it('ドラッグで動かしたあとの離しでは、ピンは立たない', async () => {
    const { answer, user } = setup();
    const dialog = await open(user);
    await user.click(within(dialog).getByRole('button', { name: /コメントを付ける/ }));
    const viewport = within(dialog).getByRole('application');
    fireEvent.pointerDown(viewport, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(viewport, { pointerId: 1, clientX: 160, clientY: 130 });
    fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 160, clientY: 130 });
    expect(within(dialog).queryByRole('textbox', { name: /のコメント/ })).toBeNull();
    expect(answer()).toBeUndefined();
  });

  it('ビューアを閉じるとき、書きかけのコメントは確定される（空なら捨てる）', async () => {
    const { answer, user } = setup();
    const dialog = await open(user);
    await user.click(within(dialog).getByRole('button', { name: /コメントを付ける/ }));
    const viewport = within(dialog).getByRole('application');
    const stage = found(dialog.querySelector<HTMLElement>('.cmp-stage'), '拡大の枠');
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(viewport, { pointerId: 1, button: 0, clientX: 20, clientY: 10 });
    fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 20, clientY: 10 });
    await user.type(within(dialog).getByRole('textbox', { name: 'ピン 1 のコメント' }), '書きかけ');
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(answer()?.pins).toEqual([{ opt: 'a', block: 0, x: 10, y: 10, text: '書きかけ' }]);
  });

  it('ズームの計算：カーソルの下の点は動かない。全体表示は、中央・余白つき。測れないときは等倍', () => {
    const v = zoomAt({ scale: 1, x: 0, y: 0 }, 2, 100, 50);
    expect(v).toEqual({ scale: 2, x: -100, y: -50 });
    expect(fitView({ w: 1000, h: 500 }, { w: 200, h: 100 })).toEqual({ scale: 4.7, x: 30, y: 15 });
    expect(fitView({ w: 0, h: 0 }, { w: 200, h: 100 })).toEqual({ scale: 1, x: 0, y: 0 });
    expect(zoomAt({ scale: 10, x: 0, y: 0 }, 3, 0, 0).scale).toBe(10);
  });
});

describe('確認画面', () => {
  const review = (store: AppStore) => {
    act(() => store.getState().goToReview());
    return found(document.querySelector<HTMLElement>('.rv-item'), '確認画面の行');
  };

  it('選んだ案の名前・案ごとの意見（案の名前つき）・ピンの場所と本文が出る（件数だけにしない）', () => {
    const { store } = setup();
    act(() => store.getState().setValue(DESIGN, 'a'));
    give(store, {
      notes: { a: '良い', c: '惜しい', b: '   ' },
      pins: [pin('a', 0, 10, 20, 'ここ'), pin('c', 0, 80, 80, 'そこ')],
    });
    const row = within(review(store));
    expect(row.getByRole('list', { name: '選んだ案' })).toHaveTextContent('案 A');
    const opinions = within(row.getByRole('region', { name: '案ごとの意見' }));
    expect(opinions.getByText('案 A')).toBeInTheDocument();
    expect(opinions.getByText('良い')).toBeInTheDocument();
    expect(opinions.getByText('案 C')).toBeInTheDocument();
    expect(opinions.getByText('惜しい')).toBeInTheDocument();
    expect(opinions.queryByText('案 B')).toBeNull(); // 空白だけの意見は、出さない
    const pins = within(row.getByRole('region', { name: 'ピン付きコメント' }));
    expect(pins.getByText('ここ')).toBeInTheDocument();
    expect(pins.getByText('そこ')).toBeInTheDocument();
    expect(pins.getByText(/^案 A・/)).toBeInTheDocument();
  });

  it('選んでいなくても、意見・ピンがあれば出る（片方だけなら、その片方だけ）', () => {
    const { store } = setup();
    give(store, { notes: { b: '選ばないが、書いた' } });
    const row = within(review(store));
    expect(row.getByText('選ばないが、書いた')).toBeInTheDocument();
    expect(row.queryByRole('region', { name: 'ピン付きコメント' })).toBeNull();
    expect(row.queryByRole('list', { name: '選んだ案' })).toBeNull();
  });

  it('意見もピンもなければ、その行は出ない', () => {
    const { store } = setup();
    act(() => store.getState().setValue(DESIGN, 'a'));
    expect(within(review(store)).queryByRole('region')).toBeNull(); // 意見・ピンの欄が出ない
  });
});

const META: ServerMeta = {
  closed: false,
  closeMessage: '',
  round: 1,
  waiting: false,
  pendingMore: null,
  notice: null,
  messages: [],
  host: null,
};
const NEW_OPTION = option('d', '案 D', { preview: [{ type: 'markdown', content: 'もっとシンプル' }] });

describe('別の案を見たい（AI モード）', () => {
  it('オフライン（live が null）では、出ない', () => {
    setup();
    expect(screen.queryByText('別の案を見たい')).toBeNull();
  });

  it('allowMore: false なら、AI モードでも出ない', () => {
    setup(compareSurvey({ allowMore: false }), { api: fakeSessionApi() });
    expect(screen.queryByText('別の案を見たい')).toBeNull();
  });

  it('指示（1000 字まで）と数（1〜3）を送る → スケルトンのカード → 新しい案が届くと、カードが増える（選択・ピンは、そのまま）', async () => {
    const api = fakeSessionApi();
    const { answer, store, user } = setup(compareSurvey(), { api });
    await user.click(screen.getByRole('radio', { name: /案 B/ }));
    give(store, {
      pins: [pin('b', 1, 5, 5, '残る')],
    });

    const prompt = screen.getByPlaceholderText('例）もっとシンプルに');
    expect(prompt).toHaveAttribute('maxlength', '1000');
    await user.type(prompt, 'もっとシンプルに');
    await user.selectOptions(screen.getByRole('combobox', { name: '案の数' }), '2');
    await user.click(screen.getByRole('button', { name: '別の案を作ってもらう' }));

    expect(api.requestMore).toHaveBeenCalledWith(
      expect.objectContaining({ question: 'design', count: 2, prompt: 'もっとシンプルに' }),
    );
    expect(document.querySelectorAll('.cmp-skel')).toHaveLength(2);
    expect(screen.getByText(/AI が、2 案を作っています/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI が案を作っています/ })).toBeDisabled();

    // AI が apply した（SSE survey）：新しい案が 1 つ・pendingMore は null
    act(() => {
      store.getState().receiveSurvey({
        survey: compareSurvey({}, [NEW_OPTION]),
        hash: asSurveyHash('h2'),
        meta: META,
      });
    });
    expect(document.querySelectorAll('.cmp-skel')).toHaveLength(0);
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(document.querySelector('.cmp-card[data-oid="d"]')).toHaveClass('is-entering');
    expect(document.querySelector('.cmp-card[data-oid="a"]')).not.toHaveClass('is-entering');
    expect(screen.getByRole('radio', { name: /案 B/ })).toHaveAttribute('aria-checked', 'true');
    expect(answer()).toMatchObject({ value: 'b', pins: [{ text: '残る' }] });
    expect(document.querySelector('.cmp-pin[data-pin-index="0"]')).toHaveTextContent('1');
  });

  it('リロード（サーバーの状態の取り込み）でも、返事待ちのスケルトンが復元される', async () => {
    const { store } = setup(compareSurvey(), { api: fakeSessionApi() });
    act(() => {
      store.getState().adoptServerSnapshot({
        survey: compareSurvey(),
        hash: asSurveyHash('h1'),
        sheet: emptySheet(),
        meta: { ...META, pendingMore: { question: DESIGN, count: 3 } },
      });
      store.getState().start();
    });
    expect(document.querySelectorAll('.cmp-skel')).toHaveLength(3);
  });

  it('別の質問の返事待ちでは、この質問にスケルトンは出ない', () => {
    const { store } = setup(compareSurvey(), { api: fakeSessionApi() });
    act(() => {
      store.getState().adoptServerSnapshot({
        survey: compareSurvey(),
        hash: asSurveyHash('h1'),
        sheet: emptySheet(),
        meta: { ...META, pendingMore: { question: OTHER, count: 2 } },
      });
      store.getState().start();
    });
    expect(document.querySelectorAll('.cmp-skel')).toHaveLength(0);
    expect(screen.getByText(/ほかの質問の案を、AI が作っています/)).toBeInTheDocument();
  });

  it('5 分たっても返事がなければ、「返事がありません」と再送のボタン', async () => {
    vi.useFakeTimers();
    const api = fakeSessionApi();
    const { store } = setup(compareSurvey(), { api });
    act(() => {
      store.getState().adoptServerSnapshot({
        survey: compareSurvey(),
        hash: asSurveyHash('h1'),
        sheet: emptySheet(),
        meta: { ...META, pendingMore: { question: DESIGN, count: 2 } },
      });
      store.getState().start();
    });
    expect(screen.queryByText('AI から返事がありません。')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000 - 1);
    });
    expect(screen.queryByText('AI から返事がありません。')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('AI から返事がありません。');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'もう一度、依頼する' }));
    });
    expect(api.requestMore).toHaveBeenCalledWith(expect.objectContaining({ question: 'design', count: 2 }));
    expect(screen.queryByText('AI から返事がありません。')).toBeNull(); // 待ち直し（もう一度、5 分）
  });

  it('送れなかったとき（サーバーにつながらない・受け付けない）は、その場に、日本語のエラーが出る。スケルトンは残らない', async () => {
    const api = fakeSessionApi({
      requestMore: vi.fn(async () => ({ ok: false as const, errors: [{ kind: 'network' as const }] })),
    });
    const { user } = setup(compareSurvey(), { api });
    await user.click(screen.getByRole('button', { name: '別の案を作ってもらう' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('AI への依頼を送れませんでした'));
    expect(document.querySelectorAll('.cmp-skel')).toHaveLength(0);
    expect(screen.getByRole('button', { name: '別の案を作ってもらう' })).toBeEnabled(); // もう一度、押せる
  });

  it('案が上限（8 案）なら、依頼できない', () => {
    const extra = ['d', 'e', 'f', 'g', 'h'].map((id) =>
      option(id, `案 ${id}`, { preview: [{ type: 'markdown', content: id }] }),
    );
    setup(compareSurvey({}, extra), { api: fakeSessionApi() });
    expect(screen.queryByRole('button', { name: '別の案を作ってもらう' })).toBeNull();
    expect(screen.getByText(/上限（8 案）に達しています/)).toBeInTheDocument();
  });
});

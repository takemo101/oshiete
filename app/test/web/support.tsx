// 画面（web）のテストが共有する道具：定義の例・jsdom に無いブラウザ機能の代用・ストアと画面の組み立て。
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { asSurveyHash, type Survey } from '../../src/shared';
import { App } from '../../src/web/App';
import { parseDefinition } from '../../src/web/definition';
import { ImportFileProvider } from '../../src/web/features/export/import-file';
import type { SessionApi } from '../../src/web/features/session/api';
import { createMemoryProgressStore, type ProgressStore } from '../../src/web/persistence/progress-store';
import { createMemoryPreferenceStore } from '../../src/web/persistence/ui-preferences';
import { createAppStore } from '../../src/web/store/app-store';
import { AppStoreProvider } from '../../src/web/store/context';
import type { AppStore } from '../../src/web/store/state';

/** 検査済みの定義（定義の誤りは、テストの失敗） */
export function surveyOf(raw: Record<string, unknown>): Survey {
  const parsed = parseDefinition(raw);
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
  return parsed.value.survey;
}

const choice = (id: string, label: string, extra: Record<string, unknown> = {}) => ({ id, label, ...extra });

/** いろいろな種類の質問を持つ定義（1 問ずつ） */
export const SAMPLE = {
  id: 'web-test',
  title: 'テストのアンケート',
  description: '説明です。',
  layout: 'question',
  comments: true,
  sections: [
    {
      title: '現状',
      questions: [
        {
          id: 'tool',
          type: 'single',
          title: '何で管理していますか？',
          required: true,
          options: [choice('excel', 'Excel'), choice('paper', '紙'), choice('other', 'その他', { other: true })],
        },
        {
          id: 'pain',
          type: 'multi',
          title: '困りごと',
          max: 2,
          options: [
            choice('a', '転記'),
            choice('b', '遅い'),
            choice('c', 'ミス'),
            choice('none', '特になし', { exclusive: true }),
          ],
        },
        { id: 'load', type: 'scale', title: '負担は？', min: 1, max: 5, minLabel: '軽い', maxLabel: '重い' },
        { id: 'why', type: 'text', title: '理由は？', showIf: { q: 'tool', is: 'paper' } },
      ],
    },
    {
      title: 'これから',
      questions: [
        {
          id: 'order',
          type: 'rank',
          title: '大事な順',
          top: 2,
          options: [choice('x', 'X'), choice('y', 'Y'), choice('z', 'Z')],
        },
        { id: 'wish', type: 'text', title: '要望', multiline: true },
      ],
    },
  ],
} as const;

/** jsdom に無い、ブラウザの機能を補う（ダイアログ・スクロール・画面幅） */
export function installBrowserFakes(options: { wide?: boolean } = {}): void {
  const dialog = HTMLDialogElement.prototype;
  dialog.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  dialog.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width') ? (options.wide ?? true) : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

export interface Harness {
  readonly store: AppStore;
  readonly progress: ProgressStore;
}

export function createHarness(survey: Survey, options: Partial<Parameters<typeof createAppStore>[0]> = {}): Harness {
  const progress = createMemoryProgressStore();
  const store = createAppStore({
    survey,
    hash: asSurveyHash('h1'),
    saved: null,
    prefill: null,
    storageWritable: true,
    preferences: createMemoryPreferenceStore(),
    api: null,
    host: null,
    ...options,
  });
  return { store, progress };
}

export function renderApp(store: AppStore) {
  return render(
    <AppStoreProvider store={store}>
      <ImportFileProvider>
        <App />
      </ImportFileProvider>
    </AppStoreProvider>,
  );
}

/** 通信のポートの偽物（呼ばれた内容を記録し、結果は、テストが決める） */
export function fakeSessionApi(overrides: Partial<SessionApi> = {}): SessionApi {
  return {
    fetchState: vi.fn(),
    putState: vi.fn(async () => ({ ok: true as const, value: true as const })),
    submit: vi.fn(async () => ({ ok: true as const, value: true as const })),
    requestMore: vi.fn(async () => ({ ok: true as const, value: true as const })),
    connect: vi.fn(() => ({ close() {} })),
    ...overrides,
  };
}

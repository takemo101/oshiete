// 入口：埋め込みの定義を読み、ストア・保存・サーバー（AI モード・ホスト型）の同期をつないで、画面を描く。
import { createRoot } from 'react-dom/client';
import { invariant } from '../shared';
import { App } from './App';
import { collaborateNoticeView, embeddedFailureView } from './boot-view';
import { readEmbedded } from './embedded';
import { startTheme } from './features/chrome/theme';
import { ImportFileProvider } from './features/export/import-file';
import { createHttpSessionApi } from './features/session/api';
import { startLiveSync } from './features/session/live-sync';
import { serveMermaidFrom } from './markdown/mermaid';
import { startAutosave } from './persistence/autosave';
import { browserStorage, createBrowserProgressStore } from './persistence/progress-store';
import { createBrowserPreferenceStore } from './persistence/ui-preferences';
import { createAppStore } from './store/app-store';
import { AppStoreProvider } from './store/context';
import './styles/app.css';

async function boot(): Promise<void> {
  const host = document.getElementById('app');
  invariant(host, '#app がありません');
  const root = createRoot(host);

  const embedded = readEmbedded(document);
  if (!embedded.ok) {
    root.render(embeddedFailureView(embedded.errors[0]));
    return;
  }
  const { survey, hash, prefill, live } = embedded.value;
  if (live?.mode === 'host' && live.share === 'collaborate') {
    root.render(collaborateNoticeView(survey.title)); // 共同回答は、まだ使えない（フェーズ 2）：サーバーへは、何も送らない
    return;
  }

  const storage = browserStorage();
  const progress = createBrowserProgressStore(storage);
  const preferences = createBrowserPreferenceStore(storage);
  const api = live ? createHttpSessionApi(live) : null;
  if (live) serveMermaidFrom('/vendor/mermaid.min.js'); // サーバーがあるとき：図の描画に、サーバーの mermaid を使う
  const store = createAppStore({
    survey,
    hash,
    saved: progress.load(survey.id),
    prefill,
    storageWritable: progress.writable,
    preferences,
    api,
    host: live?.mode === 'host' ? { deadline: live.deadline } : null,
  });
  startTheme(store);
  startAutosave(store, progress);
  if (api) {
    root.render(<p className="loading">読み込んでいます…</p>);
    await startLiveSync(store, api);
  }
  root.render(
    <AppStoreProvider store={store}>
      <ImportFileProvider>
        <App preferences={preferences} />
      </ImportFileProvider>
    </AppStoreProvider>,
  );
}

void boot();

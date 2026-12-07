// 入口：埋め込みの定義を読み、ストア・保存・サーバー（AI モード・ホスト型）の同期をつないで、画面を描く。
import { createRoot } from 'react-dom/client';
import { startBrowserTheme } from '../appearance/browser';
import { invariant } from '../shared';
import { App } from './App';
import { embeddedFailureView } from './boot-view';
import { readEmbedded } from './embedded';
import { startTheme } from './features/chrome/theme';
import { ImportFileProvider } from './features/export/import-file';
import { createHttpSessionApi } from './features/session/api';
import { startLiveSync } from './features/session/live-sync';
import { createHttpRoomApi } from './features/session/room-api';
import { startRoomSync } from './features/session/room-sync';
import { serveMermaidFrom } from './markdown/mermaid';
import { startAutosave } from './persistence/autosave';
import { createBrowserNameStore } from './persistence/participant-name';
import { browserStorage, createBrowserProgressStore } from './persistence/progress-store';
import { createBrowserPreferenceStore } from './persistence/ui-preferences';
import { createAppStore } from './store/app-store';
import { AppStoreProvider } from './store/context';
import './styles/app.css';

// 保存された外観（ライト・ダーク・自動）を、描く前に反映する（ちらつき防止）
startBrowserTheme();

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

  const storage = browserStorage();
  const progress = createBrowserProgressStore(storage);
  const preferences = createBrowserPreferenceStore(storage);
  // 共同回答（`share:"collaborate"`）：回答は、サーバーの部屋が持つ。ブラウザには、保存しない（名前だけ覚える）
  const room = live?.mode === 'host' && live.share === 'collaborate' ? live : null;
  const roomApi = room ? createHttpRoomApi(room.api) : null;
  const api = live && !room ? createHttpSessionApi(live) : null;
  if (live) serveMermaidFrom('/vendor/mermaid.min.js'); // サーバーがあるとき：図の描画に、サーバーの mermaid を使う
  const store = createAppStore({
    survey,
    hash,
    saved: room ? null : progress.load(survey.id),
    prefill,
    storageWritable: progress.writable,
    preferences,
    api,
    host: live?.mode === 'host' ? { deadline: live.deadline, respondent: live.respondent } : null,
    collab: roomApi ? { api: roomApi, names: createBrowserNameStore(storage) } : null,
  });
  startTheme(store);
  if (!room) startAutosave(store, progress);
  if (roomApi || api) root.render(<p className="loading">読み込んでいます…</p>);
  if (roomApi) await startRoomSync(store, roomApi);
  else if (api) await startLiveSync(store, api);
  root.render(
    <AppStoreProvider store={store}>
      <ImportFileProvider>
        <App preferences={preferences} />
      </ImportFileProvider>
    </AppStoreProvider>,
  );
}

void boot();

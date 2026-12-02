// 画面（React）のビルドと、開発サーバー。
// - root は src/web。出力は skills/oshiete/public/app.html（JS・CSS を、すべて 1 つの HTML に埋め込んだ「雛形」）。
//   オフラインの単体 HTML も、AI モードの画面も、この 1 ファイルから作る（CLI が、プレースホルダを置換する）。
// - **`vite build` を、そのまま実行すると、skills/oshiete/public/ を書き換える**。試すときは `--outDir /tmp/…` を付ける。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src', 'web');

export default defineConfig({
  root,
  base: './',
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: {
    outDir: '../../../skills/oshiete/public',
    emptyOutDir: false, // mermaid.min.js など、別に置くファイルがある（scripts/build-web.ts が管理）
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      input: path.join(root, 'app.html'),
      // shared は、import しただけでは、何も実行しない設計。画面が使わない部分（zod のスキーマを持つ session/protocol.ts など）を、バンドルから外す
      treeshake: { moduleSideEffects: [{ test: /[\\/]src[\\/]shared[\\/]/, sideEffects: false }] },
    },
  },
  server: { host: '127.0.0.1', port: 5173 },
});

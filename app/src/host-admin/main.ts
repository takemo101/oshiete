// 管理画面の入口（esbuild で `admin.js` にする。`admin.html` が読む）。
import { startBrowserTheme } from '../appearance/browser';
import { mountAdmin } from './app';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false; // 許可がない・使えない環境：画面が「手でコピーしてください」と案内する
  }
}

/** 文字を、ファイルとして保存する（Blob のダウンロード。使い終わったら、すぐ破棄する） */
function saveText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/tab-separated-values;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// 保存された外観（ライト・ダーク・自動）を、描く前に反映する（ちらつき防止）
startBrowserTheme();

const root = document.getElementById('admin');
if (root === null) throw new Error('#admin がありません');
mountAdmin(root, { fetch: (input, init) => window.fetch(input, init), copyText, saveText, window });

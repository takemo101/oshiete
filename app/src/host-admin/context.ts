// 画面（screens/）が使う、アプリの機能。
import type { AdminClient } from './client';
import type { Route } from './route';

export interface AdminContext {
  readonly client: AdminClient;
  /** クリップボードに書く。できなければ false（画面が、手でコピーするよう案内する） */
  readonly copyText: (text: string) => Promise<boolean>;
  /** 画面を移る。`notice` は、移った先で、短く知らせる */
  readonly navigate: (route: Route, notice?: string) => void;
  /** URL だけを、いまの画面に合わせる（描き直さない。戻るボタンの履歴は、増やさない） */
  readonly replaceRoute: (route: Route) => void;
  /** 短い知らせ（数秒で消える。読み上げられる） */
  readonly toast: (message: string) => void;
  /** 文字をファイルとして保存する（ブラウザのダウンロード。招待の URL の一覧を、手元に残すとき） */
  readonly saveText: (filename: string, text: string) => void;
  /** MCP の URL（このオリジンの `/mcp`） */
  readonly mcpUrl: string;
  /** 回答者の URL（このオリジンの `/s/<id>`） */
  readonly respondentUrl: (id: string) => string;
}

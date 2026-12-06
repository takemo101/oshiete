// 画面（screens/）が使う、アプリの機能。
import type { AdminClient } from './client';
import type { Route } from './route';

export interface AdminContext {
  readonly client: AdminClient;
  /** クリップボードに書く。できなければ false（画面が、手でコピーするよう案内する） */
  readonly copyText: (text: string) => Promise<boolean>;
  /** 画面を移る。`notice` は、移った先の先頭に出す */
  readonly navigate: (route: Route, notice?: string) => void;
}

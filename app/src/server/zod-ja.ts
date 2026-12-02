// zod の標準のエラー文を、日本語にする。`server/`・`cli/` の入口（`createApp`・`runCli`）だけが呼ぶ（何度呼んでも同じ）。
// 画面（web/）は、呼ばない：zod の言語ファイルを、画面のバンドルに入れない（shared は、この import をしない）。
import { z } from 'zod';
import { setZodMessages } from '../shared';

export function installJapaneseZodMessages(): void {
  setZodMessages(z.locales.ja().localeError);
}

// 取り込む回答ファイルの下ごしらえ：上限・拡張子の検査と、`File.text()` での読み込み。
// 送れないものは、理由つきで除く（API には送らない）。1 つ除いても、ほかは続ける。
export const MAX_IMPORT_FILES = 200;
export const MAX_IMPORT_BYTES = 1024 * 1024;

export interface ImportInput {
  readonly name: string;
  readonly text: string;
}

export interface ExcludedFile {
  readonly name: string;
  readonly reason: string;
}

export interface PreparedFiles {
  /** API に送るもの（選んだ順） */
  readonly send: readonly ImportInput[];
  /** 画面で除いたもの（上限・拡張子・読み込みの失敗） */
  readonly excluded: readonly ExcludedFile[];
}

const EXTENSION = /\.(md|json)$/i;

export async function prepareFiles(files: readonly File[]): Promise<PreparedFiles> {
  const send: ImportInput[] = [];
  const excluded: ExcludedFile[] = [];
  for (const file of files) {
    if (!EXTENSION.test(file.name)) {
      excluded.push({ name: file.name, reason: '.md か .json のファイルではありません' });
    } else if (file.size > MAX_IMPORT_BYTES) {
      excluded.push({ name: file.name, reason: '1 MB を超えています' });
    } else if (send.length >= MAX_IMPORT_FILES) {
      excluded.push({ name: file.name, reason: `1 回に取り込めるのは、${MAX_IMPORT_FILES} ファイルまでです` });
    } else {
      const text = await file.text().then(
        (t) => t,
        () => undefined, // 読み込みの失敗（異常）：このファイルだけ、除く
      );
      if (text === undefined) excluded.push({ name: file.name, reason: 'ファイルを読めませんでした' });
      else send.push({ name: file.name, text });
    }
  }
  return { send, excluded };
}

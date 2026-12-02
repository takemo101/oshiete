// 回答ファイルの書き出し（ダウンロード・クリップボード）。ブラウザの機能を使う所なので、ここで、失敗（Fault）を受け止める。

const pad = (n: number): string => String(n).padStart(2, '0');

/** `20261202-1530` */
export const stamp = (d: Date): string =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;

/** `<アンケート id>-<お名前>-<日時>.answers.<拡張子>` */
export function answersFileName(surveyId: string, respondent: string, ext: 'md' | 'json' | 'csv', at: Date): string {
  const name = respondent
    .trim()
    // biome-ignore lint/suspicious/noControlCharactersInRegex: ファイル名に使えない制御文字を除く
    .replace(/[\\/:*?"<>|\s\u0000-\u001f]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
  return `${surveyId}-${name ? `${name}-` : ''}${stamp(at)}.answers.${ext}`;
}

export function downloadText(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.className = 'sr-only';
  document.body.append(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

/** クリップボードへ。使えなければ、`fallback`（読み取り専用の欄）で選んで、`execCommand` を試す。コピーできたか */
export async function copyText(text: string, fallback: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (fault) {
    console.warn('oshiete: クリップボードに書けません', fault);
  }
  if (!fallback) return false;
  fallback.value = text;
  fallback.hidden = false;
  fallback.focus();
  fallback.select();
  try {
    return document.execCommand('copy');
  } catch (fault) {
    console.warn('oshiete: コピーできません', fault);
    return false;
  }
}

// サーバーが直接出す、簡素な HTML：入口・パスワードの入力画面・「まだ使えません」。画面のバンドルは、読まない（スクリプトなし）。
import { escapeHtml } from '../shared';

const STYLE = `body{font:16px/1.7 system-ui,sans-serif;margin:0;padding:2rem 1rem;background:#f8fafc;color:#0f172a}
main{max-width:28rem;margin:10vh auto 0;background:#fff;border:1px solid #cbd5e1;border-radius:.75rem;padding:1.5rem}
h1{font-size:1.25rem;margin:0 0 .75rem;overflow-wrap:anywhere}p{margin:.5rem 0}
label{display:block;margin:1rem 0 .25rem;font-weight:600}
input{box-sizing:border-box;width:100%;font:inherit;padding:.5rem .6rem;border:1px solid #64748b;border-radius:.4rem}
button{margin-top:1rem;font:inherit;padding:.5rem 1.25rem;border:0;border-radius:.4rem;background:#1d4ed8;color:#fff;cursor:pointer}
button:focus-visible,input:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}
.err{color:#b91c1c;font-weight:600}
@media (prefers-color-scheme:dark){body{background:#0f172a;color:#e2e8f0}main{background:#1e293b;border-color:#475569}input{background:#0f172a;color:inherit}.err{color:#fca5a5}}`;

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

export const rootPage = (): string =>
  page(
    'oshiete',
    '<h1>oshiete</h1>\n<p>アンケートの回答を集めるサーバーです。回答するには、共有された URL を開いてください。</p>',
  );

export const notFoundPage = (): string =>
  page('見つかりません', '<h1>見つかりません</h1>\n<p>このページは、ありません。</p>');

export const unavailablePage = (title: string, message: string): string =>
  page(title, `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(message)}</p>`);

export type GateNotice = 'wrong' | 'throttled';

const NOTICES: Readonly<Record<GateNotice, string>> = {
  wrong: 'パスワードが違います。',
  throttled: '試行が多すぎます。しばらくしてから、やり直してください。',
};

/** パスワードの入力画面（スクリプトなしのフォーム）。題は、HTML エスケープする */
export function gatePage(survey: { readonly id: string; readonly title: string }, notice: GateNotice | null): string {
  const message = notice === null ? '' : `<p class="err" role="alert">${NOTICES[notice]}</p>\n`;
  return page(
    survey.title,
    `<h1>${escapeHtml(survey.title)}</h1>
<p>このアンケートは、パスワードが必要です。</p>
${message}<form method="post" action="/s/${escapeHtml(survey.id)}/unlock">
<label for="password">パスワード</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
<button type="submit">入る</button>
</form>`,
  );
}

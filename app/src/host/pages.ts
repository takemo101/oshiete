// サーバーが直接出す、簡素な HTML：入口・パスワードの入力画面・招待の案内。画面のバンドルは、読まない（スクリプトは、外観を反映する `/theme.js` だけ）。
import { escapeHtml } from '../shared';

const STYLE = `body{font:16px/1.7 system-ui,sans-serif;margin:0;padding:2rem 1rem;background:#f8fafc;color:#0f172a}
main{max-width:28rem;margin:10vh auto 0;background:#fff;border:1px solid #cbd5e1;border-radius:.75rem;padding:1.5rem}
h1{font-size:1.25rem;margin:0 0 .75rem;overflow-wrap:anywhere}p{margin:.5rem 0}
label{display:block;margin:1rem 0 .25rem;font-weight:600}
input{box-sizing:border-box;width:100%;font:inherit;padding:.5rem .6rem;border:1px solid #64748b;border-radius:.4rem}
button{margin-top:1rem;font:inherit;padding:.5rem 1.25rem;border:0;border-radius:.4rem;background:#1d4ed8;color:#fff;cursor:pointer}
button:focus-visible,input:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}
.err{color:#b91c1c;font-weight:600}
/* 外観：OS に従う（既定）か、/theme.js が付ける <html data-theme> で選ぶ。暗い色は、2 通りに適用する（中身は同じ） */
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) body{background:#0f172a;color:#e2e8f0}:root:not([data-theme=light]) main{background:#1e293b;border-color:#475569}:root:not([data-theme=light]) input{background:#0f172a;color:inherit}:root:not([data-theme=light]) .err{color:#fca5a5}}
:root[data-theme=dark] body{background:#0f172a;color:#e2e8f0}:root[data-theme=dark] main{background:#1e293b;border-color:#475569}:root[data-theme=dark] input{background:#0f172a;color:inherit}:root[data-theme=dark] .err{color:#fca5a5}`;

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<script src="/theme.js"></script>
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

/** 招待のアンケートを、リンクなしで開いたとき（中立：フォームなし。題も、出さない） */
export const invitePromptPage = (): string =>
  page(
    'oshiete',
    '<h1>招待されたリンクから開いてください</h1>\n<p>このアンケートは、招待された人だけが回答できます。リンクは、招待した人から、お受け取りください。</p>',
  );

/** 知らない・形が不正・別のアンケートの token（取り消しか、存在しないかを、区別しない） */
export const linkUnavailablePage = (): string =>
  page(
    'このリンクは使えません',
    '<h1>このリンクは使えません</h1>\n<p>リンクが正しいか、もう一度、確かめてください。</p>',
  );

/** 取り消された招待のリンク */
export const inviteRevokedPage = (): string =>
  page(
    'このリンクは、取り消されました',
    '<h1>このリンクは、取り消されました</h1>\n<p>招待した人に、新しいリンクを頼んでください。</p>',
  );

export const throttledPage = (): string =>
  page('試行が多すぎます', '<h1>試行が多すぎます</h1>\n<p>しばらくしてから、やり直してください。</p>');

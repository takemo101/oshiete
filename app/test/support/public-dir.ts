// 偽の public/（画面の雛形 app.html と mermaid.min.js）。プレースホルダは、本物の雛形と同じ。
import fs from 'node:fs';
import path from 'node:path';

/** 偽の mermaid（`</script` を含む。埋め込みで、HTML が壊れないことを確かめる） */
export const FAKE_MERMAID = `globalThis.__mermaid = { render() { return "</script>" + "<!-- x -->"; } };\n${'/* pad */'.repeat(200)}`;

export const FAKE_TEMPLATE = `<!doctype html>
<html lang="ja">
<head><meta charset="utf-8"><title>__TITLE__</title></head>
<body>
<div id="app"></div>
<script type="application/json" id="oshiete-survey">__SURVEY_JSON__</script>
<script type="application/json" id="oshiete-meta">__META_JSON__</script>
<script type="application/json" id="oshiete-live">__LIVE_JSON__</script>
__MERMAID__
<script>globalThis.__engine = "FAKE-ENGINE";</script>
</body>
</html>
`;

export function makePublicDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'app.html'), FAKE_TEMPLATE);
  fs.writeFileSync(path.join(dir, 'mermaid.min.js'), FAKE_MERMAID);
  return dir;
}

/** HTML の中の、<script type="application/json" id="..."> を読む */
export function jsonScript(html: string, id: string): unknown {
  const m = new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`).exec(html);
  if (!m?.[1]) throw new Error(`${id} がありません`);
  return JSON.parse(m[1]);
}

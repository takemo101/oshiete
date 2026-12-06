// 定義の「元の JSON」を、Survey（検査して正規化した値）と対にして覚える。
// 書き出す（「アンケートの定義（.json）を書き出す」）のは、正規化した値ではなく、受け取った JSON そのもの：
// `oshiete check`・`build`・`host publish` に、そのまま渡せる（画像の埋め込みも、そのまま）。
// 定義は、埋め込み・サーバーの状態・SSE・共同回答の部屋から届く。どれも、ここで検査するので、境界が 1 か所にそろう。
import { invariant, type ParsedSurvey, parseSurvey, type Result, type Survey, type SurveyIssue } from '../shared';

/** Survey の中身は変えない（不変）：同じ Survey の値に、同じ元の JSON が対応する */
const sources = new WeakMap<Survey, unknown>();

/** 検査して、成功したら、元の JSON を覚える */
export function parseDefinition(raw: unknown): Result<ParsedSurvey, SurveyIssue> {
  const parsed = parseSurvey(raw);
  if (parsed.ok) sources.set(parsed.value.survey, raw);
  return parsed;
}

/** 書き出す内容：元の JSON を、2 スペースで整えたもの（末尾に改行） */
export function definitionText(survey: Survey): string {
  invariant(sources.has(survey), '定義の元の JSON がありません（parseDefinition を通っていません）');
  return `${JSON.stringify(sources.get(survey), null, 2)}\n`;
}

export const definitionFileName = (survey: Survey): string => `${survey.id}.survey.json`;

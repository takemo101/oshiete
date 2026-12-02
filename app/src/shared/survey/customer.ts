// 顧客に渡す形（AI 専用のキーを除いた定義）と、そのハッシュ。
// **ハッシュの値を変えない**：顧客の手元にある古い HTML が書き出した回答（`survey.hash`）と、今の定義の一致を見るため。
import { asSurveyHash, type SurveyHash } from '../ids';
import { isObject, isString } from '../json';
import type { CustomerSurveyJson } from './types';

/** 顧客に渡さないキー。`_` で始まるキーも、同様 */
const AI_ONLY_KEYS: readonly string[] = ['intent', 'purpose', 'audience', 'notes'];

/** 顧客に渡さない（AI 専用の）キーか */
export const isAiOnlyKey = (key: string): boolean => AI_ONLY_KEYS.includes(key) || key.startsWith('_');

function strip(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(strip);
  if (isObject(v)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v)) if (!isAiOnlyKey(k)) out[k] = strip(v[k]);
    return out;
  }
  return v;
}

/** intent・purpose・audience・notes・`_` 始まりのキーを、全階層で除いた複製 */
export function stripForCustomer(raw: unknown): CustomerSurveyJson {
  const stripped = strip(raw);
  return isObject(stripped) ? stripped : {};
}

/** キーの順序に依らない JSON 文字列 */
function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (isObject(v)) {
    const body = Object.keys(v)
      .sort()
      .filter((k) => v[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`);
    return `{${body.join(',')}}`;
  }
  return JSON.stringify(v) ?? '';
}

/** 53 ビットの文字列ハッシュ（cyrb53 系）。値は、旧実装と同じ */
function hash53(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** 顧客に見える内容のハッシュ。画像の埋め込みなどの加工の前の定義から求める（CLI と画面で同じ値になる） */
export function hashSurvey(raw: unknown): SurveyHash {
  return asSurveyHash(hash53(stableStringify(strip(raw))));
}

const MERMAID_FENCE = /(^|\n)\s*(```|~~~)\s*mermaid\b/;

/** 定義の中で、mermaid（` ```mermaid ` のコードブロック、または `type: 'mermaid'` のブロック）を使っているか */
export function usesMermaid(raw: unknown): boolean {
  if (isString(raw)) return MERMAID_FENCE.test(raw);
  if (Array.isArray(raw)) return raw.some(usesMermaid);
  if (isObject(raw)) return (raw.type === 'mermaid' && isString(raw.content)) || Object.values(raw).some(usesMermaid);
  return false;
}

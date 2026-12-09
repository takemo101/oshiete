// 要求の本文を、上限を数えながら読む（Workers にも Node にもある `ReadableStream` だけ。`Buffer` は使わない）。
import type { Context } from 'hono';

export class HttpError extends Error {
  constructor(
    readonly status: 400 | 413,
    message: string,
  ) {
    super(message);
  }
}

/** 本文の上限（バイト） */
export const LIMITS = {
  /** 回答者の保存・提出 */
  respondent: 1024 * 1024,
  /** 管理者（画像を埋め込んだ定義。D1 の 1 行は 2MB まで） */
  admin: 3 * 1024 * 1024,
  /** 共同回答の `ops`（50 個まで） */
  room: 256 * 1024,
  /** 招待者の追加（名前 200 人） */
  invites: 128 * 1024,
  /** 回答ファイルの取り込み（200 ファイル × 1MB ＋ 余白） */
  import: 16 * 1024 * 1024,
  /** パスワードの入力 */
  unlock: 16 * 1024,
} as const;

export async function readText(c: Context, limit: number): Promise<string> {
  const declared = Number(c.req.header('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw tooLarge(limit);
  const reader = c.req.raw.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader !== undefined) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.length;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge(limit);
    }
    chunks.push(next.value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return new TextDecoder().decode(all);
}

const tooLarge = (limit: number): HttpError =>
  new HttpError(413, `本文が大きすぎます（${Math.floor(limit / 1024)}KB まで）`);

/** 本文を JSON にする。空の本文は、`required` でなければ `{}` */
export async function readJson(c: Context, limit: number, required = true): Promise<unknown> {
  const text = await readText(c, limit);
  if (text.trim() === '') {
    if (required) throw new HttpError(400, '本文（JSON）が必要です');
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, '本文が、JSON として読めません');
  }
}

// 締め切り（`--deadline`）の検査。時刻とタイムゾーンを含む ISO 8601 だけ（日付だけだと、どの時刻・どの地域か決まらない）。
import { fail, ok, type Result } from '../../../shared';

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** ISO 8601（例 `2026-12-31T23:59:00+09:00`）を、UTC の ISO 文字（`…Z`）にする */
export function parseDeadline(text: string, flag = '--deadline'): Result<string, string> {
  const date = new Date(text);
  if (!ISO_WITH_ZONE.test(text) || Number.isNaN(date.getTime()))
    return fail(
      `${flag} は、時刻とタイムゾーンつきの ISO 8601 で指定してください: ${JSON.stringify(text)}（例: 2026-12-31T23:59:00+09:00）`,
    );
  return ok(date.toISOString());
}

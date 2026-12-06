// 日時の表示と、`datetime-local` の入力との変換（どちらも、ブラウザのローカル時刻）。
const two = (n: number): string => String(n).padStart(2, '0');

/** 「2026-12-31 18:00」（ローカル時刻）。読めない値は、そのまま */
export function formatDateTime(iso: string | null): string {
  if (iso === null) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** ISO → `datetime-local` の値（`YYYY-MM-DDTHH:mm`）。空・読めない値は '' */
export function toLocalInput(iso: string | null): string {
  const text = formatDateTime(iso);
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text) ? text.replace(' ', 'T') : '';
}

/** `datetime-local` の値 → ISO。空・読めない値は undefined */
export function fromLocalInput(value: string): string | undefined {
  if (value === '') return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 締め切りまでの残り：「あと 3 日」「あと 5 時間」「あと 20 分」。過ぎていれば「期限が過ぎました」。読めない値は空 */
export function untilLabel(iso: string, now: number = Date.now()): string {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return '';
  const left = at - now;
  if (left <= 0) return '期限が過ぎました';
  if (left < HOUR) return `あと ${Math.max(1, Math.ceil(left / MINUTE))} 分`;
  if (left < DAY) return `あと ${Math.floor(left / HOUR)} 時間`;
  return `あと ${Math.floor(left / DAY)} 日`;
}

/** 更新の時刻：直近は「たったいま」「3 分前」「2 時間前」、それ以前は日時 */
export function agoLabel(iso: string, now: number = Date.now()): string {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return iso;
  const passed = now - at;
  if (passed < 0 || passed >= DAY) return formatDateTime(iso);
  if (passed < MINUTE) return 'たったいま';
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)} 分前`;
  return `${Math.floor(passed / HOUR)} 時間前`;
}

const NUMBER = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
export const formatNumber = (n: number): string => NUMBER.format(n);

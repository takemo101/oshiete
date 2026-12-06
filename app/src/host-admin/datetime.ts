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

const NUMBER = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
export const formatNumber = (n: number): string => NUMBER.format(n);

// 日時の表示（この端末の時刻で、「12/2 15:30」）：AI からのメッセージの時刻・ホスト型の締め切り。読めない時刻は、空。
export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

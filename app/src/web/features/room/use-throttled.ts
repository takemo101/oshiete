// 値の変わり方を、ゆるめる：最初の値は、すぐ。そのあとの変化は、`ms` に 1 回まで（最後の値が、必ず出る）。
// 「編集中」のように、頻繁に変わる表示を、読み上げ（`aria-live`）に流すとき、うるさくしないために使う。
import { useEffect, useRef, useState } from 'react';

export function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(Date.now());
  useEffect(() => {
    if (Object.is(value, shown)) return;
    const wait = Math.max(0, last.current + ms - Date.now());
    const timer = setTimeout(() => {
      last.current = Date.now();
      setShown(value);
    }, wait);
    return () => clearTimeout(timer);
  }, [value, shown, ms]);
  return shown;
}

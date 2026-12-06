// 画面を始められなかったとき（定義が読めない）の表示。
import type { BootFailure } from './embedded';

export function embeddedFailureView(failure: BootFailure | undefined) {
  const { title, lines } = failure ?? { title: '画面を始められません', lines: [] };
  return (
    <main className="fatal">
      <h1>{title}</h1>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </main>
  );
}

// 画面を始められなかったとき（定義が読めない）と、まだ使えないとき（共同回答）の表示。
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

/** 共同回答（ホスト型のフェーズ 2）：まだ使えない。回答の画面は、出さない（何も送らない） */
export function collaborateNoticeView(title: string) {
  return (
    <main className="fatal calm">
      <p className="fatal-sub">{title}</p>
      <h1>共同回答は、まだ使えません</h1>
      <p>
        このアンケートは、おおぜいで 1
        つの回答を作る形式です。この形式は、まだ使えません。アンケートを渡してくれた方にお知らせください。
      </p>
    </main>
  );
}

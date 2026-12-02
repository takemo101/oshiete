// 図を描けない理由（想定内の失敗）。読み取り・描画の途中で投げ、`render.ts`（境界）で、1 回だけ Result にする。
// 理由は、利用者（と AI）に見せる文言：「何が問題か」が分かるように書く。
export class DrawioError extends Error {
  override readonly name = 'DrawioError';
}

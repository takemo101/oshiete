// 共同回答：参加者の表示名の規則（サーバーと同じ：制御文字なし・20 字まで・空なら「匿名」）。

export const ANONYMOUS = '匿名';
const NAME_MAX = 20;

/** 入力された名前を、送れる形にする（制御文字を除き、前後の空白を除き、20 字までに切る。空なら「匿名」） */
export function participantName(raw: string): string {
  const cleaned = raw.replace(/\p{Cc}/gu, '').trim();
  let name = '';
  for (const ch of cleaned) {
    if (name.length + ch.length > NAME_MAX) break;
    name += ch;
  }
  return name.trim() || ANONYMOUS;
}
